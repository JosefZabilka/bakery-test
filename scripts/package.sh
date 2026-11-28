#!/usr/bin/env bash
# Builds dist/ for shared hosting: dist/www/ (upload its contents into the web root by FTP) and
# dist/bakery-install.zip (the same + the guide), then docs/install-ftp.md (copied as
# dist/NAVOD-INSTALACE.md): the host needs no shell, the browser installer /install/ does the rest.
# Nothing is uploaded from here.
#
#   make package                                  website as a single-page app (works with any catalogue)
#   make package PRERENDER_API=https://domena.cz  website with prerendered pages from that API (SEO),
#                                                 SITE_URL overrides the canonical origin
#
# The package never contains .env, uploaded photos, exports, tests or dev dependencies.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIST="${DIST:-$ROOT/dist}"
WWW="$DIST/www"
COMPOSER_BIN="${COMPOSER_BIN:-composer}"
PRERENDER_API="${PRERENDER_API:-}"
# An empty SITE_URL would win over the shop's web URL in the prerender.
[ -n "${SITE_URL:-}" ] || unset SITE_URL
cd "$ROOT"

# Node dependencies: installed here, so `make package` works on a fresh clone. npm ci runs when
# node_modules is missing or older than package-lock.json (npm writes node_modules/.package-lock.json
# on every install). PHP dependencies are installed into the package itself further down.
if [ ! -f node_modules/.package-lock.json ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
  echo "› npm ci (node_modules missing or older than package-lock.json)"
  npm ci --no-audit --no-fund
fi
# Composer is needed for the API part; fail now rather than after the frontend builds.
if ! $COMPOSER_BIN --version >/dev/null 2>&1; then
  echo "Composer not found ($COMPOSER_BIN): install Composer or set COMPOSER_BIN, e.g. make package COMPOSER_BIN=\"php composer.phar\"." >&2
  exit 1
fi
case "$DIST" in
  "$ROOT"/*) ;;
  *) echo "DIST must be inside the repository ($DIST)." >&2; exit 1 ;;
esac

rm -rf "$DIST"
mkdir -p "$WWW"

echo "› website"
if [ -n "$PRERENDER_API" ]; then
  API_URL="$PRERENDER_API" npm run build:static -w web
  web_mode="prerendered from $PRERENDER_API"
else
  npm run build -w web
  web_mode="single-page app"
fi
cp -R web/dist/. "$WWW/"
if [ -z "$PRERENDER_API" ]; then
  cp deploy/ftp/web-spa.htaccess "$WWW/.htaccess"
else
  # Shared hosts often refuse `Options` in .htaccess (AllowOverride without Options): the whole site
  # then answers 500. The rewrite rules map the prerendered pages themselves, so MultiViews can stay
  # as the host has it.
  sed -i.bak 's/^Options -MultiViews$/# Options -MultiViews (left out of the FTP package, see scripts\/package.sh)/' "$WWW/.htaccess"
  rm -f "$WWW/.htaccess.bak"
  if grep -q '^Options' "$WWW/.htaccess"; then echo "web .htaccess still sets Options" >&2; exit 1; fi
fi

echo "› admin"
npm run build -w admin
mkdir -p "$WWW/admin"
cp -R admin/dist/. "$WWW/admin/"
cp deploy/ftp/admin.htaccess "$WWW/admin/.htaccess"

echo "› workshop app"
npm run build -w workshop
mkdir -p "$WWW/dilna"
cp -R workshop/dist/. "$WWW/dilna/"
cp deploy/ftp/dilna.htaccess "$WWW/dilna/.htaccess"

# Source maps and Vite's build manifest only help debugging/the prerender and make the upload larger.
find "$WWW" -name '*.map' -type f -delete
find "$WWW" -name '.vite' -type d -prune -exec rm -rf {} +

echo "› api (composer --no-dev)"
# '/.*' = every dotfile of the api root: .env*, tool caches (.phpstan.cache, .phpunit.cache), configs.
rsync -a \
  --exclude '/.*' --exclude '/vendor/' --exclude '/var/' --exclude '/tests/' \
  --exclude '/docs/' --exclude '/public/media/' --exclude '/phpstan*' \
  --exclude '/phpunit*' --exclude '/db/docker-init/' \
  --exclude '.DS_Store' \
  api/ "$WWW/api/"
$COMPOSER_BIN install -d "$WWW/api" --no-dev --optimize-autoloader --no-interaction --no-progress --quiet
cp deploy/ftp/api.htaccess "$WWW/api/.htaccess"
mkdir -p "$WWW/api/var/exports" "$WWW/media"
cp deploy/ftp/media.htaccess "$WWW/media/.htaccess"

echo "› browser installer (/install/)"
mkdir -p "$WWW/install"
cp deploy/ftp/install/index.php deploy/ftp/install/app.php deploy/ftp/install/.htaccess "$WWW/install/"

cp docs/install-ftp.md "$DIST/NAVOD-INSTALACE.md"
commit="$(git rev-parse --short HEAD 2>/dev/null || echo unknown)"
dirty="$(git status --porcelain 2>/dev/null | head -1)"
{
  echo "commit: $commit${dirty:+ (+ uncommitted changes)}"
  echo "built: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "website: $web_mode"
} > "$DIST/BUILD.txt"

# Guard: no secrets, state or dev-only files in the package.
leaks="$(find "$DIST" \( -name '.env' -o -name '.env.*' -o -name '*.map' -o -name 'install.lock' -o -name 'auto-worker.stamp' \
  -o -path '*/vendor/phpunit' -o -path '*/api/tests' -o -path '*/media/mock' -o -path '*/api/.*cache' \) -print)"
if [ -n "$leaks" ]; then
  echo "Package contains files that must not be uploaded:" >&2
  echo "$leaks" >&2
  exit 1
fi

# One file to hand over: the guide, BUILD.txt and www/ (dotfiles like .htaccess included).
(cd "$DIST" && zip -qrX bakery-install.zip NAVOD-INSTALACE.md BUILD.txt www -x '*.DS_Store')
if unzip -Z1 "$DIST/bakery-install.zip" | grep -E '(^|/)\.env($|\.)|install\.lock$' >&2; then
  echo "bakery-install.zip contains files that must not be uploaded" >&2
  exit 1
fi

echo "✓ $DIST ($(du -sh "$WWW" | cut -f1), zip $(du -h "$DIST/bakery-install.zip" | cut -f1), website: $web_mode)"
