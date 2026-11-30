# Pekárna U Lípy

**Test project:** a reservation system for a small bakery. Customers reserve bread and pastries for pickup;
staff see the reservations and the bake list.

| Folder | What |
|---|---|
| `web/` | Customer website (Czech): offer, cart, pickup or delivery, order page, customer accounts |
| `admin/` | Staff admin at `/admin` (Czech): reservations, production, products, customers, stats, messages, delivery, e-mails, users |
| `workshop/` | PIN app for the bakery floor at `/dilna/` (works offline) |
| `site/` | **Preloaf** presentation website of the system (Czech, static + PHP contact form); the U Lípy website above is its live demo |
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
make package  # dist/bakery-website.zip: the customer website as static files (HTML/CSS/JS + .htaccess, config.js)
              # dist/bakery-system.zip:  API (vendor/ via composer --no-dev), /admin/, /dilna/, media/, installer /install/
              # SYSTEM_URL=https://system.example.cz prerenders the website from that system and points config.js at it
              # (PRERENDER_API=<url> when the system shares the website's domain); runs npm ci itself; needs Composer
```

The system needs Apache (mod_rewrite, .htaccess), PHP 8.3+ and MySQL 8.0/8.4 (5.6.5+ and 5.7 work)
or MariaDB 10.3+; the website only Apache. Older servers are refused by the installer with a Czech
message (`Support/DatabaseServer.php`). CI runs the API suite on MySQL 8.4, 8.0, 5.7, 5.6 and
MariaDB 10.3, 10.6, 11.4; dev stays on MySQL 8.4, so keep SQL portable: no upsert row alias, no
`utf8mb4_0900_*`, no JSON SQL functions, `DatabaseServer::lockForClaim()` instead of SKIP LOCKED,
JSON columns via the `JsonColumns` migration trait (`DatabaseEngineTest` blocks the known cases).
No shell, Composer, Node or cron on the host. Both go into one web root, or the system onto a
subdomain of the website (cookies need the same site). Five steps (Czech guide for the bakery:
`docs/install-ftp.md`):

1. Create a MySQL or MariaDB database (`utf8mb4`) in the hosting panel and note its credentials.
2. Upload the **contents** of `www/` from `bakery-system.zip` (incl. `.htaccess` files) to the
   system's (sub)domain root.
3. Open `https://system-domain/install/`: it checks the server, asks for the website address,
   the database and the owner account, writes `api/.env`, creates the tables, seeds and locks
   itself. Delete `install/` over FTP.
4. Upload the contents of `www/` from `bakery-website.zip` to the website's root (the same folder
   when it shares the domain). System on a subdomain: set `apiUrl` in `config.js` to its address.
5. Sign in at `/admin/` as the owner, fill in the bakery details, send a test e-mail (Nastavení › E-maily ›
   Odesílání: SMTP, or the hosting's `mail()` with no setup), make a test booking.

The website calls `<apiUrl>/api/v1` with credentials; the installer puts the website's origin
into `ALLOWED_ORIGINS` and makes `MEDIA_URL` absolute when the website is on another host.
E-mails and exports run after API requests (`WORKER_AUTO=1`, at most once a minute);
`/api/cron.php?token=<CRON_TOKEN>` is an optional URL cron. Templates for `.htaccess` and the
installer: `deploy/ftp/`; logic in `api/src/Install/`.

## Connect an existing bakery website

The API is plain JSON over HTTP. Endpoint docs: `api/docs/phase1-api.md` to `phase6-api.md` and
`settings-api.md`.

1. Deploy the API and set `api/.env` (`WEB_URL`, `ORDER_LINK_SECRET`, `MAIL_*`).
2. Add your site's origin to `ALLOWED_ORIGINS` (comma separated). Only these origins may call
   state-changing endpoints.
3. Call the public endpoints from your site, for example `GET /api/v1/public/home`.

Other domains (partner sites) and site keys (`X-Site-Key`) are supported by the API (`settings-api.md`), but the
admin has no screen for them yet. There is no embed widget.

## Preloaf presentation website (`site/`)

Five prerendered pages (Domů, Funkce, Ukázka, Instalace, Kontakt) + 404, sitemap.xml and robots.txt,
built from the Figma page «Preloaf – web». `make site` runs it in Vite (`make site-api` for the contact
form), `make site-preview` serves the build like Apache does, `make check-site` runs its checks.
`make package` adds `dist/preloaf-site.zip` (upload `www/` to any Apache + PHP host). Settings when building:

| Variable | Empty (default) | Set |
|---|---|---|
| `PRELOAF_SITE_URL` | `https://preloaf.cz` | canonical origin, sitemap |
| `PRELOAF_DEMO_URL` | «Vyzkoušet ukázku» → `/ukazka` (screenshots) | opens the live demo website in a new tab |
| `PRELOAF_DOWNLOAD_URL` | Instalace shows «Napište nám» | «Stáhnout Preloaf» button |
| `PRELOAF_CONTACT_EMAIL` | no direct e-mail on Kontakt | «Radši e-mail? Napište na …» |
| `PRELOAF_CONTACT_TO` | messages are only stored in `api/var/` | contact form also mails them there (`api/config.php`) |

Screenshots in `site/public/img/screens` are real screens of the demo bakery (light mode only).

## More

Code and comments are in English, UI copy in Czech. No secrets in the repository: `.env` files are
gitignored and `api/.env.example` lists every setting.
