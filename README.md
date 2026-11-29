# Pekárna U Lípy

**Test project:** a reservation system for a small bakery. Customers reserve bread and pastries for pickup;
staff see the reservations and the bake list.

| Folder | What |
|---|---|
| `web/` | Customer website (Czech): offer, cart, pickup or delivery, order page, customer accounts |
| `admin/` | Staff admin at `/admin` (Czech): reservations, production, products, customers, stats, messages, delivery, e-mails, users |
| `workshop/` | PIN app for the bakery floor at `/dilna/` (works offline) |
| `api/` | PHP 8.3 + Slim 4 REST JSON API `/api/v1/…`, the mail worker and the export worker |

## Run it locally

Prerequisites: PHP 8.3+ with `pdo_mysql` and Argon2, Composer, Node 22, Docker (only for MySQL and Mailpit).

```bash
make install                    # composer install + npm ci
cp api/.env.example api/.env    # set ORDER_LINK_SECRET (required) and OWNER_PASSWORD
make db                         # terminal 1: MySQL 8.4 on 127.0.0.1:3316 (databases bakery, bakery_test)
make mailpit                    # terminal 2: test e-mails; SMTP 127.0.0.1:1025, inbox http://localhost:8025
make migrate seed               # schema, roles, settings, owner account, mock products
make api                        # terminal 3: http://localhost:8180/api/v1/health
make worker                     # terminal 4: sends the e-mail outbox every 10 s
make export-worker              # optional: builds customer/stats exports
make web                        # terminal 5: http://localhost:5180
make admin                      # terminal 6: http://localhost:5181/admin
make workshop                   # optional: http://localhost:5182/dilna/
```

`ORDER_LINK_SECRET` needs at least 32 characters (`php -r 'echo bin2hex(random_bytes(32)), PHP_EOL;'`);
without it the seed fails. Without `OWNER_PASSWORD` the seed prints a random one. MySQL needs a few
seconds after its first start before `make migrate` connects.

Sign in to the admin with `OWNER_EMAIL` / `OWNER_PASSWORD` from `api/.env`. E-mails (for example a password
reset) show up in Mailpit. `make help` lists all targets; `make reset-db` rebuilds the database. Ports can
be changed, e.g. `make api API_PORT=8190` (also `WEB_PORT`, `ADMIN_PORT`, `DB_PORT`).

## Checks

```bash
make check    # = scripts/ci.sh: php-cs-fixer, PHPStan, PHPUnit, ESLint, tsc, Vitest, builds
```

## Install on shared hosting (FTP)

```bash
make package  # dist/bakery-install.zip (+ the same unpacked in dist/www/): website, /admin/, /dilna/,
              # the API with vendor/ (composer --no-dev) and the browser installer /install/
              # works on a fresh clone: runs npm ci itself when node_modules is missing or stale; needs Composer
```

The host needs only Apache (mod_rewrite, .htaccess), PHP 8.3+ and MySQL 8: no shell, Composer,
Node or cron. Five steps (detailed Czech guide for the bakery: `docs/install-ftp.md`):

1. Create a MySQL 8 database (`utf8mb4`) in the hosting panel and note its credentials.
2. Unzip `bakery-install.zip` and upload the **contents** of `www/` (incl. `.htaccess` files)
   to the domain root over FTP.
3. Open `https://your-domain/install/`: it checks the server, asks for the database and the
   owner account, writes `api/.env`, creates the tables, seeds and locks itself.
4. Delete the `install/` folder over FTP.
5. Sign in at `/admin/` as the owner, fill in the bakery details and SMTP, make a test booking.

E-mails and exports run after API requests
(`WORKER_AUTO=1`, at most once a minute); `/api/cron.php?token=<CRON_TOKEN>` is an optional URL
cron. Templates for `.htaccess` and the installer: `deploy/ftp/`; logic in `api/src/Install/`.

## Connect an existing bakery website

The API is plain JSON over HTTP. Endpoint docs: `api/docs/phase1-api.md` to `phase6-api.md` and
`settings-api.md`.

1. Deploy the API and set `api/.env` (`WEB_URL`, `ORDER_LINK_SECRET`, `MAIL_*`).
2. Add your site's origin to `ALLOWED_ORIGINS` (comma separated). Only these origins may call
   state-changing endpoints.
3. Call the public endpoints from your site, for example `GET /api/v1/public/home`.

Other domains (partner sites) and site keys (`X-Site-Key`) are supported by the API (`settings-api.md`), but the
admin has no screen for them yet. There is no embed widget.

## More

Code and comments are in English, UI copy in Czech. No secrets in the repository: `.env` files are
gitignored and `api/.env.example` lists every setting.
