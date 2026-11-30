# Pekárna U Lípy – local development. `make help` lists the targets.
SHELL := /bin/bash
ROOT := $(dir $(abspath $(lastword $(MAKEFILE_LIST))))
COMPOSER_BIN ?= composer
PHP ?= php
API_PORT ?= 8180
WEB_PORT ?= 5180
ADMIN_PORT ?= 5181
WORKSHOP_PORT ?= 5182
SITE_PORT ?= 5190
SITE_API_PORT ?= 8190
DB_PORT ?= 3316

.PHONY: help install db mailpit api worker export-worker web web-static admin workshop migrate seed reset-db check check-api check-web check-admin check-workshop package site site-api site-preview check-site

help: ## List targets
	@grep -E '^[a-z-]+:.*##' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  %-12s %s\n", $$1, $$2}'

install: ## Install PHP and Node dependencies
	cd api && $(COMPOSER_BIN) install
	npm ci

db: ## MySQL 8.4 LTS in Docker on 127.0.0.1:$(DB_PORT) (dev data in volume bakery-mysql-data)
	docker rm -f bakery-db >/dev/null 2>&1 || true
	docker run --rm --name bakery-db -p 127.0.0.1:$(DB_PORT):3306 \
	  -e MYSQL_RANDOM_ROOT_PASSWORD=1 -e MYSQL_DATABASE=bakery \
	  -e MYSQL_USER=bakery -e MYSQL_PASSWORD=bakery_dev \
	  -e TZ=Europe/Prague \
	  -v bakery-mysql-data:/var/lib/mysql \
	  -v $(ROOT)api/db/docker-init:/docker-entrypoint-initdb.d:ro \
	  mysql:8.4 --character-set-server=utf8mb4 --collation-server=utf8mb4_czech_ci

mailpit: ## Mailpit mail catcher: SMTP 127.0.0.1:1025, inbox http://localhost:8025
	docker rm -f bakery-mailpit >/dev/null 2>&1 || true
	docker run --rm --name bakery-mailpit -p 127.0.0.1:1025:1025 -p 127.0.0.1:8025:8025 axllent/mailpit:latest

api: ## PHP API on http://localhost:$(API_PORT) (built-in server)
	cd api && $(PHP) -S 127.0.0.1:$(API_PORT) -t public public/index.php

worker: ## Mail worker loop: sends email_outbox through PHPMailer every 10 s
	cd api && $(PHP) bin/mail-worker.php --loop

export-worker: ## Export worker loop: builds GDPR/stats exports into EXPORT_DIR every 10 s
	cd api && $(PHP) bin/export-worker.php --loop

web: ## Customer website (Vite) on http://localhost:$(WEB_PORT)
	npm run dev -w web -- --port $(WEB_PORT) --strictPort

web-static: ## Build the website with prerendered public pages, sitemap.xml, robots.txt (needs the API on $(API_PORT))
	API_URL=http://127.0.0.1:$(API_PORT) npm run build:static -w web

admin: ## Admin (Vite) on http://localhost:$(ADMIN_PORT)/admin/
	npm run dev -w admin -- --port $(ADMIN_PORT) --strictPort

workshop: ## Workshop app for the bakers' tablet/phone (Vite) on http://localhost:$(WORKSHOP_PORT)/dilna/
	npm run dev -w workshop -- --port $(WORKSHOP_PORT) --strictPort --host

site: ## Preloaf presentation website (Vite) on http://localhost:$(SITE_PORT); run `make site-api` for the contact form
	SITE_API_URL=http://127.0.0.1:$(SITE_API_PORT) npm run dev -w site -- --port $(SITE_PORT) --strictPort

site-api: ## Contact form endpoint of the presentation site (php -S on :$(SITE_API_PORT), messages in site/public/api/var)
	cd site/public && $(PHP) -S 127.0.0.1:$(SITE_API_PORT)

site-preview: ## Build the presentation site and serve dist/ like Apache (clean URLs, 404, contact form) on :$(SITE_API_PORT)
	npm run build -w site && cd site && $(PHP) -S 127.0.0.1:$(SITE_API_PORT) -t dist scripts/php-router.php

package: ## Build dist/bakery-website.zip (static website) + dist/bakery-system.zip (API, admin, installer) + dist/preloaf-site.zip (Preloaf presentation site, PRELOAF_* settings) for FTP (docs/install-ftp.md); SYSTEM_URL=<url> prerenders the website from that system and points config.js at it
	COMPOSER_BIN="$(COMPOSER_BIN)" SYSTEM_URL="$(SYSTEM_URL)" PRERENDER_API="$(PRERENDER_API)" SITE_URL="$(SITE_URL)" PRELOAF_SITE_URL="$(PRELOAF_SITE_URL)" PRELOAF_DEMO_URL="$(PRELOAF_DEMO_URL)" PRELOAF_DOWNLOAD_URL="$(PRELOAF_DOWNLOAD_URL)" PRELOAF_CONTACT_EMAIL="$(PRELOAF_CONTACT_EMAIL)" PRELOAF_CONTACT_TO="$(PRELOAF_CONTACT_TO)" PACKAGE_ALLOW_STALE="$(PACKAGE_ALLOW_STALE)" ./scripts/package.sh

migrate: ## Run DB migrations
	cd api && vendor/bin/phinx migrate

seed: ## Seed settings, roles, owner account and mock products/windows
	cd api && vendor/bin/phinx seed:run

reset-db: ## Roll back everything, migrate and seed again
	cd api && vendor/bin/phinx rollback -t 0 && vendor/bin/phinx migrate && vendor/bin/phinx seed:run

check: ## Everything CI runs (scripts/ci.sh)
	./scripts/ci.sh

check-api: ## php-cs-fixer, PHPStan, PHPUnit
	cd api && vendor/bin/php-cs-fixer fix --dry-run --diff && vendor/bin/phpstan analyse --memory-limit=512M --no-progress && vendor/bin/phinx migrate -e test && vendor/bin/phpunit

check-web: ## lint, typecheck, test, build of web/
	npm run lint -w web && npm run typecheck -w web && npm run test -w web && npm run build -w web

check-admin: ## lint, typecheck, test, build of admin/
	npm run lint -w admin && npm run typecheck -w admin && npm run test -w admin && npm run build -w admin

check-site: ## lint, typecheck, test (Vitest + PHP contact form), build + prerender of site/
	npm run lint -w site && npm run typecheck -w site && npm run test -w site && npm run build -w site

check-workshop: ## lint, typecheck, test, build of workshop/
	npm run lint -w workshop && npm run typecheck -w workshop && npm run test -w workshop && npm run build -w workshop
