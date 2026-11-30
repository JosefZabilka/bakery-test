#!/usr/bin/env bash
# Runs everything CI runs, locally. Needs the dev DB up (make db) and dependencies installed (make install).
set -euo pipefail
cd "$(dirname "$0")/.."

echo "== api: php-cs-fixer, PHPStan, migrations (test DB), PHPUnit"
(cd api && vendor/bin/php-cs-fixer fix --dry-run --diff \
  && vendor/bin/phpstan analyse --memory-limit=512M --no-progress \
  && vendor/bin/phinx migrate -e test \
  && vendor/bin/phpunit \
  && ${COMPOSER_BIN:-composer} audit)

echo "== web + admin: lint, typecheck, test, build, audit"
npm run lint
npm run typecheck
npm test
npm run build
npm audit --audit-level=high

echo "== package guard"
bash scripts/check-up-to-date.test.sh

echo "All checks passed."
