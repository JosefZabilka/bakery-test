#!/usr/bin/env bash
# Builds two packages for shared hosting (docs/install-ftp.md), nothing is uploaded from here:
#   dist/bakery-website.zip  the customer website as plain static files (HTML/CSS/JS + .htaccess):
#                            upload www/ into a web root, no install step. config.js in it says
#                            where the system is ('' = the same domain).
#   dist/bakery-system.zip   API, /admin/, /dilna/, media/ and the browser installer /install/:
#                            upload www/, open /install/, fill in the database and the owner.
#   dist/preloaf-site.zip    the Preloaf presentation website (prerendered static pages + the PHP
#                            contact form api/contact.php). PRELOAF_SITE_URL, PRELOAF_DEMO_URL,
#                            PRELOAF_DOWNLOAD_URL, PRELOAF_CONTACT_EMAIL set its links (site/src/config.ts),
#                            PRELOAF_CONTACT_TO the address the contact form mails to.
# Both unpacked in dist/website/www and dist/system/www; each zip = NAVOD-INSTALACE.md, BUILD.txt, www/.
#
#   make package                                    website as a single-page shell (any catalogue)
#   make package SYSTEM_URL=https://system.pekarna.cz
#                                                   website prerendered from that system's API (SEO) and
#                                                   config.js pointing at it (system on a subdomain)
#   make package PRERENDER_API=https://pekarna.cz   prerendered, system on the website's own domain
#   SITE_URL overrides the canonical origin of the prerendered pages (default: the shop's web URL).
#
#   PACKAGE_ALLOW_STALE=1 builds even when this checkout is behind origin/main (scripts/check-up-to-date.sh).
#
# The packages never contain .env, uploaded photos, exports, tests or dev dependencies.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIST="${DIST:-$ROOT/dist}"
WEB_OUT="$DIST/website/www"
SYS_OUT="$DIST/system/www"
SITE_OUT="$DIST/site/www"
COMPOSER_BIN="${COMPOSER_BIN:-composer}"
SYSTEM_URL="${SYSTEM_URL:-}"
SYSTEM_URL="${SYSTEM_URL%/}"
PRERENDER_API="${PRERENDER_API:-$SYSTEM_URL}"
# An empty SITE_URL would win over the shop's web URL in the prerender.
[ -n "${SITE_URL:-}" ] || unset SITE_URL
cd "$ROOT"

# Never ship an old main by accident (T-1198): stop when this checkout is behind origin/main.
scripts/check-up-to-date.sh

if [ -n "$SYSTEM_URL" ] && ! [[ "$SYSTEM_URL" =~ ^https?://[A-Za-z0-9.-]+(:[0-9]+)?$ ]]; then
  echo "SYSTEM_URL must be an origin like https://system.pekarna.cz (no path): $SYSTEM_URL" >&2
  exit 1
fi
# Node dependencies: installed here, so `make package` works on a fresh clone. npm ci runs when
# node_modules is missing or older than package-lock.json (npm writes node_modules/.package-lock.json
# on every install). PHP dependencies are installed into the system package itself further down.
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
mkdir -p "$WEB_OUT" "$SYS_OUT" "$SITE_OUT"

# ── bakery-website.zip ────────────────────────────────────────────────────────────────────────
echo "› website"
if [ -n "$PRERENDER_API" ]; then
  API_URL="$PRERENDER_API" npm run build:static -w web
  web_mode="prerendered from $PRERENDER_API"
else
  npm run build -w web
  web_mode="single-page app"
fi
cp -R web/dist/. "$WEB_OUT/"
if [ -z "$PRERENDER_API" ]; then
  cp deploy/ftp/web-spa.htaccess "$WEB_OUT/.htaccess"
else
  # Shared hosts often refuse `Options` in .htaccess (AllowOverride without Options): the whole site
  # then answers 500. The rewrite rules map the prerendered pages themselves, so MultiViews can stay
  # as the host has it.
  sed -i.bak 's/^Options -MultiViews$/# Options -MultiViews (left out of the FTP package, see scripts\/package.sh)/' "$WEB_OUT/.htaccess"
  rm -f "$WEB_OUT/.htaccess.bak"
  if grep -q '^Options' "$WEB_OUT/.htaccess"; then echo "web .htaccess still sets Options" >&2; exit 1; fi
fi
if [ -n "$SYSTEM_URL" ]; then
  sed -i.bak "s#apiUrl: ''#apiUrl: '$SYSTEM_URL'#" "$WEB_OUT/config.js"
  rm -f "$WEB_OUT/config.js.bak"
  grep -q "apiUrl: '$SYSTEM_URL'" "$WEB_OUT/config.js" || { echo "config.js: apiUrl not set" >&2; exit 1; }
  web_api="$SYSTEM_URL"
else
  web_api="same domain"
fi

# ── bakery-system.zip ─────────────────────────────────────────────────────────────────────────
echo "› admin"
npm run build -w admin
mkdir -p "$SYS_OUT/admin"
cp -R admin/dist/. "$SYS_OUT/admin/"
cp deploy/ftp/admin.htaccess "$SYS_OUT/admin/.htaccess"

echo "› workshop app"
npm run build -w workshop
mkdir -p "$SYS_OUT/dilna"
cp -R workshop/dist/. "$SYS_OUT/dilna/"
cp deploy/ftp/dilna.htaccess "$SYS_OUT/dilna/.htaccess"

echo "› Preloaf presentation site"
npm run build -w site
cp -R site/dist/. "$SITE_OUT/"
# Messages stored by a local `make site-api` must not ship: only the folder's .htaccess goes.
find "$SITE_OUT/api/var" -mindepth 1 ! -name '.htaccess' -exec rm -rf {} +
if [ -n "${PRELOAF_CONTACT_TO:-}" ]; then
  if ! [[ "$PRELOAF_CONTACT_TO" =~ ^[^[:space:]\'@]+@[^[:space:]\'@]+\.[a-z]+$ ]]; then
    echo "PRELOAF_CONTACT_TO is not an e-mail address: $PRELOAF_CONTACT_TO" >&2
    exit 1
  fi
  sed -i.bak "s#'to' => ''#'to' => '$PRELOAF_CONTACT_TO'#" "$SITE_OUT/api/config.php"
  rm -f "$SITE_OUT/api/config.php.bak"
  grep -q "'to' => '$PRELOAF_CONTACT_TO'" "$SITE_OUT/api/config.php" || { echo "site api/config.php: 'to' not set" >&2; exit 1; }
fi

# Source maps and Vite's build manifest only help debugging/the prerender and make the upload larger.
find "$DIST" -name '*.map' -type f -delete
find "$DIST" -name '.vite' -type d -prune -exec rm -rf {} +

echo "› api (composer --no-dev)"
# '/.*' = every dotfile of the api root: .env*, tool caches (.phpstan.cache, .phpunit.cache), configs.
rsync -a \
  --exclude '/.*' --exclude '/vendor/' --exclude '/var/' --exclude '/tests/' \
  --exclude '/docs/' --exclude '/public/media/' --exclude '/phpstan*' \
  --exclude '/phpunit*' --exclude '/db/docker-init/' \
  --exclude '.DS_Store' \
  api/ "$SYS_OUT/api/"
$COMPOSER_BIN install -d "$SYS_OUT/api" --no-dev --optimize-autoloader --no-interaction --no-progress --quiet
cp deploy/ftp/api.htaccess "$SYS_OUT/api/.htaccess"
mkdir -p "$SYS_OUT/api/var/exports" "$SYS_OUT/media"
cp deploy/ftp/media.htaccess "$SYS_OUT/media/.htaccess"
cp deploy/ftp/system-index.php "$SYS_OUT/index.php"

echo "› browser installer (/install/)"
mkdir -p "$SYS_OUT/install"
cp deploy/ftp/install/index.php deploy/ftp/install/app.php deploy/ftp/install/view.php deploy/ftp/install/style.css \
  deploy/ftp/install/logo.svg deploy/ftp/install/.htaccess "$SYS_OUT/install/"
# Self-hosted fonts (no CDN: the installer runs before anything else exists), latin + latin-ext.
mkdir -p "$SYS_OUT/install/fonts"
for f in fraunces/files/fraunces-latin-600-normal fraunces/files/fraunces-latin-ext-600-normal \
  inter/files/inter-latin-400-normal inter/files/inter-latin-ext-400-normal \
  inter/files/inter-latin-500-normal inter/files/inter-latin-ext-500-normal \
  inter/files/inter-latin-600-normal inter/files/inter-latin-ext-600-normal; do
  cp "node_modules/@fontsource/$f.woff2" "$SYS_OUT/install/fonts/"
done
cp node_modules/@fontsource/inter/LICENSE "$SYS_OUT/install/fonts/LICENSE-Inter.txt"
cp node_modules/@fontsource/fraunces/LICENSE "$SYS_OUT/install/fonts/LICENSE-Fraunces.txt"

# ── guide, build info, guards, zips ───────────────────────────────────────────────────────────
commit="$(git rev-parse --short HEAD 2>/dev/null || echo unknown)"
dirty="$(git status --porcelain 2>/dev/null | head -1)"
built="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
for part in website system; do
  cp docs/install-ftp.md "$DIST/$part/NAVOD-INSTALACE.md"
  {
    echo "package: bakery-$part.zip"
    echo "commit: $commit${dirty:+ (+ uncommitted changes)}"
    echo "built: $built"
    if [ "$part" = website ]; then
      echo "website: $web_mode"
      echo "system (config.js apiUrl): $web_api"
    fi
  } > "$DIST/$part/BUILD.txt"
done

# No secrets, state or dev-only files; and each part only has its own folders (the website must
# not overwrite the system's, or the other way round, when both go into one web root).
leaks="$(find "$DIST" \( -name '.env' -o -name '.env.*' -o -name '*.map' -o -name 'install.lock' -o -name 'auto-worker.stamp' \
  -o -path '*/vendor/phpunit' -o -path '*/api/tests' -o -path '*/media/mock' -o -path '*/api/.*cache' \) -print)"
for d in api admin dilna media install; do
  [ ! -e "$WEB_OUT/$d" ] || leaks="$leaks"$'\n'"$WEB_OUT/$d (belongs to the system)"
done
for f in index.html .htaccess config.js assets; do
  [ ! -e "$SYS_OUT/$f" ] || leaks="$leaks"$'\n'"$SYS_OUT/$f (belongs to the website)"
done
for d in admin dilna media install; do
  [ ! -e "$SITE_OUT/$d" ] || leaks="$leaks"$'\n'"$SITE_OUT/$d (belongs to the system)"
done
leaks="$leaks"$'\n'"$(find "$SITE_OUT/api/var" -mindepth 1 ! -name '.htaccess' -print)"
leaks="$(printf '%s' "$leaks" | sed '/^$/d')"
if [ -n "$leaks" ]; then
  echo "Package contains files that must not be uploaded:" >&2
  echo "$leaks" >&2
  exit 1
fi

for part in website system; do
  (cd "$DIST/$part" && zip -qrX "$DIST/bakery-$part.zip" NAVOD-INSTALACE.md BUILD.txt www -x '*.DS_Store')
  if unzip -Z1 "$DIST/bakery-$part.zip" | grep -E '(^|/)\.env($|\.)|install\.lock$' >&2; then
    echo "bakery-$part.zip contains files that must not be uploaded" >&2
    exit 1
  fi
done

{
  echo "package: preloaf-site.zip"
  echo "commit: $commit${dirty:+ (+ uncommitted changes)}"
  echo "built: $built"
  echo "site url: ${PRELOAF_SITE_URL:-https://preloaf.cz (default)}"
  echo "demo: ${PRELOAF_DEMO_URL:-none (Vyzkoušet ukázku → /ukazka)}"
  echo "download: ${PRELOAF_DOWNLOAD_URL:-none (Instalace shows Napište nám)}"
  echo "contact form mails to: ${PRELOAF_CONTACT_TO:-nobody (messages only stored in api/var)}"
} > "$DIST/site/BUILD.txt"
(cd "$DIST/site" && zip -qrX "$DIST/preloaf-site.zip" BUILD.txt www -x '*.DS_Store')
if unzip -Z1 "$DIST/preloaf-site.zip" | grep -E 'messages-.*\.jsonl$|/rate/' >&2; then
  echo "preloaf-site.zip contains stored contact messages" >&2
  exit 1
fi

echo "✓ $DIST/bakery-website.zip ($(du -h "$DIST/bakery-website.zip" | cut -f1), $web_mode, system: $web_api)"
echo "✓ $DIST/bakery-system.zip ($(du -h "$DIST/bakery-system.zip" | cut -f1))"
echo "✓ $DIST/preloaf-site.zip ($(du -h "$DIST/preloaf-site.zip" | cut -f1), Preloaf presentation site)"
