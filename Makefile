# Pekárna U Lípy – local development. `make help` lists the targets.
SHELL := /bin/bash
ROOT := $(dir $(abspath $(lastword $(MAKEFILE_LIST))))
COMPOSER_BIN ?= composer
PHP ?= php
API_PORT ?= 8180
WEB_PORT ?= 5180
ADMIN_PORT ?= 5181
DB_PORT ?= 3316

.PHONY: help install db mailpit api worker web admin migrate seed reset-db check check-api check-web check-admin

help: ## List targets
	@grep -E '^[a-z-]+:.*##' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  %-12s %s\n", $$1, $$2}'

install: ## Install PHP and Node dependencies
	cd api && $(COMPOSER_BIN) install
	npm ci

db: ## MariaDB 11.4 in Docker on 127.0.0.1:$(DB_PORT) (dev data in volume bakery-db-data)
	docker rm -f bakery-db >/dev/null 2>&1 || true
	docker run --rm --name bakery-db -p 127.0.0.1:$(DB_PORT):3306 \
	  -e MARIADB_RANDOM_ROOT_PASSWORD=1 -e MARIADB_DATABASE=bakery \
	  -e MARIADB_USER=bakery -e MARIADB_PASSWORD=bakery_dev \
	  -e TZ=Europe/Prague \
	  -v bakery-db-data:/var/lib/mysql \
	  -v $(ROOT)api/db/docker-init:/docker-entrypoint-initdb.d:ro \
	  mariadb:11.4 --character-set-server=utf8mb4 --collation-server=utf8mb4_czech_ci

mailpit: ## Mailpit mail catcher: SMTP 127.0.0.1:1025, inbox http://localhost:8025
	docker rm -f bakery-mailpit >/dev/null 2>&1 || true
	docker run --rm --name bakery-mailpit -p 127.0.0.1:1025:1025 -p 127.0.0.1:8025:8025 axllent/mailpit:latest

api: ## PHP API on http://localhost:$(API_PORT) (built-in server)
	cd api && $(PHP) -S 127.0.0.1:$(API_PORT) -t public public/index.php

worker: ## Mail worker loop: sends email_outbox through PHPMailer every 10 s
	cd api && $(PHP) bin/mail-worker.php --loop

web: ## Customer website (Vite) on http://localhost:$(WEB_PORT)
	npm run dev -w web -- --port $(WEB_PORT) --strictPort

admin: ## Admin (Vite) on http://localhost:$(ADMIN_PORT)/admin/
	npm run dev -w admin -- --port $(ADMIN_PORT) --strictPort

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
