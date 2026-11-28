# Pekárna U Lípy

Reservations for a small bakery: customers reserve bread and pastries for pickup on the website,
staff see the reservations and the bake list in the admin. Development plan: `outputs/t943/phases.md`
(den project "Testovací projekt pekárny"). This repository holds **Phase 0 – foundations**.

| Folder | What | Stack |
|---|---|---|
| `api/` | REST JSON API `/api/v1/…`, mail worker | PHP 8.3+, Slim 4, Phinx, PHPMailer, PHPUnit, PHPStan, php-cs-fixer |
| `web/` | Customer website (Czech) | React 19, Vite, TypeScript, CSS modules |
| `admin/` | Staff admin at `/admin` (Czech) | React 19, Vite, TypeScript, React Router, TanStack Query |

## Run it locally

Prerequisites: PHP 8.3+ with `pdo_mysql` and Argon2 (Homebrew PHP has both), Composer (`brew install composer`),
Node 22, Docker (for MySQL and Mailpit only).

```bash
make install                    # composer install + npm ci
cp api/.env.example api/.env    # local settings; set OWNER_PASSWORD or the seed prints a random one
make db                         # terminal 1: MySQL 8.4 LTS on 127.0.0.1:3316 (+ test DB bakery_test)
make mailpit                    # terminal 2: SMTP 127.0.0.1:1025, inbox http://localhost:8025
make migrate seed               # schema + roles, settings, owner account, mock catalogue
make api                        # terminal 3: http://localhost:8180/api/v1/health
make worker                     # terminal 4: sends the e-mail outbox every 10 s
make web                        # terminal 5: http://localhost:5180 (design kit for now)
make admin                      # terminal 6: http://localhost:5181/admin
```

In the den the same six commands are services of the `monorepo` subproject (`db`, `mailpit`, `api`,
`mail-worker`, `web`, `admin`); start them with `start_services`.

### Database

Production runs **MySQL** (CEO decision, 28 Nov 2026), so dev, tests and CI run **MySQL 8.4 LTS**
(`mysql:8.4` image, tested on 8.4.13) with `utf8mb4` / `utf8mb4_czech_ci`. Keep SQL portable to MySQL
8.4: no MariaDB-only syntax (`RETURNING`, sequences); upserts use the row alias
`INSERT … VALUES (…) AS new ON DUPLICATE KEY UPDATE col = new.col` (the `VALUES()` function is
deprecated in MySQL). Phinx runs with `column_null_default => false`: a column is `NOT NULL` unless
its migration says `'null' => true`. `DatabaseEngineTest` checks the engine, collation and these rules.

Dev data lives in the Docker volume `bakery-mysql-data`; the old MariaDB volume `bakery-db-data` is no
longer used (`docker volume rm bakery-db-data` once you don't need it). A fresh volume creates
`bakery` and `bakery_test` (`api/db/docker-init`); then `make migrate seed`.

The Vite dev servers proxy `/api` to the PHP server, so the session cookie stays first-party.
Sign in at http://localhost:5181/admin with `OWNER_EMAIL` / `OWNER_PASSWORD` from `api/.env`.
"Zapomenuté heslo" sends the reset e-mail to Mailpit (http://localhost:8025); the link opens
`/admin/nove-heslo`.

## Checks

```bash
make check          # = scripts/ci.sh: php-cs-fixer, PHPStan (level 8), PHPUnit, composer audit,
                    #   ESLint (+ jsx-a11y), tsc, Vitest, Vite build, npm audit
```

PHPUnit integration tests run against `bakery_test` (created by the DB container, migrated by the
script). GitHub Actions runs the same in `.github/workflows/ci.yml`.

## Phase 0 contents

- **DB** (`api/db/migrations`): `staff_users`, `roles`, `role_permissions`, `staff_sessions`, `login_attempts`,
  `password_resets`, `email_outbox`, `email_log`, `settings`, `audit_log`, `migrations` (Phinx), plus
  `product_categories`, `products`, `product_baking_days`, `opening_hours`, `pickup_windows`, `closed_days`
  for the mock seed. Phase 1 adds reservations on top.
- **Seed** (`api/db/seeds`, idempotent): 5 roles with the permission map (`api/src/Auth/Permissions.php`),
  shop settings, the owner account, 14 mock products in 4 categories, opening hours and pickup windows.
- **API**: `GET /api/v1/health`, `GET /api/v1/csrf`, `POST /api/v1/admin/auth/login`, `POST …/logout`,
  `GET …/me`, `POST …/forgot-password`, `POST …/reset-password`. Errors are JSON
  `{"error": {"code", "message", "fields"?}}` with Czech messages.
- **Staff auth**: Argon2id hashes; server-side sessions (cookie `bakery_staff`, HttpOnly, SameSite=Lax,
  Secure behind HTTPS, only the token hash is stored); "Zůstat přihlášen 30 dní" = 30-day session,
  otherwise 12 h sliding; 5 failed logins within 10 min lock the e-mail for 10 min (same answer for unknown
  e-mails, dummy hash against timing); 30 failures per IP in 10 min throttle the IP. CSRF: double-submit
  token (`bakery_csrf` cookie + `X-CSRF-Token` header) bound to the session, plus an `Origin` allow-list.
  Reset links: 30 min, single use, only the newest works, max 3 per hour; a reset signs out every device
  and signs in the current one. Every admin route checks a permission (`RequirePermission`).
- **Audit log**: `audit_log` records staff logins, logouts, reset requests and resets (who, when, before/after);
  `Bakery\Audit\AuditLog` is the service phase 1 uses for reservations, products and settings.
- **E-mail**: every e-mail goes into `email_outbox` in the transaction of the change; `api/bin/mail-worker.php`
  sends it with PHPMailer (5 attempts, back-off 1/5/15/60 min, `email_log` per attempt, `SKIP LOCKED` for
  parallel workers). The v6 layout (`api/src/Mail/EmailLayout.php`): 600 px tables, inline CSS, preheader,
  bulletproof button with VML, light-only colour scheme, plain-text part.
- **Design tokens**: `web/src/styles/tokens.css` (Web color) and `admin/src/styles/tokens.css` (Admin color),
  light only.
- **UI kits** from Figma c9z2hwtSSV5xOypMwK7TLz (specs `outputs/t957`): web Button, Input, Password input,
  Badge, Chip, Stepper, Alert, Toast, Product card, Line item, Time slot, Day tab, Cart bar, Header, Footer,
  Logo/Mark, favicon, apple-touch-icon (preview at `/`); admin Button, Badge, Checkbox, Toggle, Radio, Input,
  Alert, Nav item + Sidebar, Tabs, Toast, Dialog, Side panel, Table, Skeleton (preview at `/admin/kit`) and
  the login screens A01, U08, A02 + reset page.

## Phase 1 API

Public reservations (offer, pickup windows, cart check, guest checkout with idempotency key, signed order
link with self-cancel and .ics) and admin reservations, phone orders, products with photos and daily limits,
pickup times and closed days, and the production list. Endpoints, rules and error codes:
[`api/docs/phase1-api.md`](api/docs/phase1-api.md). New settings in `api/.env`: `WEB_URL`,
`ORDER_LINK_SECRET` (required), `ORDER_LINK_KEY_ID`, `ORDER_LINK_OLD_SECRETS`, `MEDIA_DIR`, `MEDIA_URL`.

## Phase 2 API (website catalogue)

`GET /public/home`, `/public/categories`, `/public/categories/{slug}`, `/public/products/{slug}?date=` (day tabs,
next free day, allergens, related) and `/public/search?q=` (ignores case and diacritics), plus the admin
category form `GET/PUT /admin/categories/{id}` and its photo upload (owner only). Products gained `featured`
and `allergens`. Details: [`api/docs/phase2-api.md`](api/docs/phase2-api.md). Existing DB: `make migrate` (or
`vendor/bin/phinx migrate`) and `vendor/bin/phinx seed:run -s A6WebsiteMenuSeeder` for the full menu.

## Phase 1 website (`web/`)

Guest reservation for pickup, light mode only (Figma frames W-M03–W-M16, W-D03–W-D05, WA-M16, G-M/G-D 01–10,
legal W-M57/58, W-D22/23; measured specs in the den outputs t973). Routes: `/nabidka` (offer, `?den=` and
`?kategorie=`), `/kosik`, `/vyzvednuti` and `/kontakt` (mobile steps 2–3; one page W-D04 from 1024 px),
`/potvrzeni`, `/o/{number}?t=` (guest order page; `&zrusit=1` opens the cancel dialog), `/obchodni-podminky`,
`/ochrana-osobnich-udaju`. Pages of later phases are not linked.
- Stock, windows, deadlines and "today/tomorrow" come from the API; the client only previews (stepper max =
  server remaining) and takes the server's numbers on every cart check and on a 409 (`stock_changed`,
  `window_full`). Submit uses an `Idempotency-Key` per request body (same body after a network error = same key).
- Cart in `localStorage` (no personal data); contact draft and the last order (with its link token) in
  `sessionStorage` of the tab. The order page drops `t` from the address bar and keeps it in memory,
  sends `noindex` + `no-referrer`; `/o/` and the checkout pages are disallowed in `robots.txt`.
- Shared cancel components for the phase 3 profile: `CancelPanel`, `CancelDialog`, `CancelDeadline`, `CancelTerms`
  in `web/src/components`.
- Legal texts are marked "Pracovní znění" until reviewed (Q13); `web/public/img/storefront.jpg` is a Pixabay
  stand-in (pixabay.com/photos/1868925).
- A production host must serve `index.html` for unknown paths (SPA) and should add `Referrer-Policy: no-referrer`
  for `/o/*`.

## Phase 1 admin

Staff admin at `/admin` (light mode only), specs from Figma via `outputs/t974` (Bragi) and the plan `outputs/t969/phases.md`:

- **Shell**: sidebar with only the live phase 1 items (Rezervace with today's active count, Výroba, Produkty,
  Časy vyzvednutí) and «Nová rezervace»; top bar with breadcrumb, global reservation search and today's date.
- **Rezervace** `/rezervace` (R01–R04): Dnes / Zítra / Týden, status filter, table grouped by pickup window,
  one-tap Potvrdit / Vydat with a 6 s «Vrátit» toast, auto refresh every 30 s (web reservations appear on their own),
  loading / empty / error with stale data, A4 print of the day or week.
- **Detail** `/rezervace/:id` (R06, R08): items, customer, pickup incl. the order's own «Zrušit sám do …», history
  («Zrušil zákazník na webu»), Potvrdit / Vydat / Upravit / Zrušit (reason, e-mail E07b) / Obnovit.
- **Nová rezervace** `/rezervace/nova`, edit `/rezervace/:id/upravit` (R07): phone/e-mail lookup of a known
  customer, day + window (a full window can be overbooked), products with the day's remaining stock, saved as Potvrzená.
- **Výroba** `/vyroba` (P01, P03–P05): per product reservations + «Do prodejny» estimate (saved on blur, undo) =
  Celkem upéct, grouped by category, rows expand to their orders, A4 print with a tick column.
- **Produkty** `/produkty` (E11–E24): tabs with counts, search, «Dnes» badge, «Na webu» toggle with undo,
  add/edit side panel (photo upload JPG/PNG ≥ 1200 × 900 ≤ 10 MB, baking days, one-day limit), delete + undo.
- **Časy vyzvednutí** `/casy-vyzvednuti` (F01, F02): opening hours, windows per day with capacity, overlap checks,
  Uzávěrka, days ahead, customer self-cancel toggle + deadlines (new orders only), closed days, unsaved-changes bar.

API addition: `GET /admin/products?date=` and `GET /admin/products/{id}?date=` return `stock` of that day
(default today). E2E: `outputs/t948/e2e.mjs` (headless Chrome over CDP).

## Defaults for the plan's open questions

Answers we assumed until the owner decides (from `outputs/t944/context.md`):

| # | Question | Default used |
|---|---|---|
| Q1 | Hosting | Local only. PHP built-in server + MySQL 8.4 LTS (Docker only for DB and Mailpit; production DB is MySQL). Mail worker = loop script locally, cron every minute on hosting (`php bin/mail-worker.php`). No staging deploy script yet: there is no staging target. |
| Q2 | PHP framework | Slim 4 + PHPMailer. |
| Q3 | Opening days | Út–Pá 7–18, So 7–12 (website version); admin can change them in phase 1. Seeded windows: Út–Pá 7–9, 9–11, 11–13, 13–15, 15–18; So 7–9, 9–11, 11–12. |
| Q5 | Real data | Mock: 17 products (phase 2 menu) in Chléb / Pečivo / Sladké / Vánočka, address "Lipová 12", phone +420 601 234 567, sender objednavky@pekarnaulipy.cz, cutoff 18:00 the day before, 7 days ahead. |
| Q6 | Guest cancel link | Guests cancel by phone; no guest link in phase 1; E02/E07 show the phone instead of links. |
| Q8 | Category texts | Title, lead, up to 5 facts and 5 tips + photo per category, edited in a small admin form (owner). |
| Q9 | Product detail | Description (≤ 500) and the 14 EU allergens by number; null = not filled in yet. |
| Q10 | Undesigned pages | Built from existing components (week view = list grouped by day). |
| Q13 | Legal texts | Placeholder text, clearly marked (phase 1). |
| Q14 | System e-mails | v6 layout with short copy (staff password reset is the first one). |
| Q17 | "Nevyzvednutá" | Not in phase 1. |
| Q20 | SMTP account | PHPMailer → Mailpit (127.0.0.1:1025) only. Real SMTP = set `MAIL_*` in `.env` after the decision. |
| Q21 | Photos | Pixabay stand-ins from `outputs/t922/photos` (seed paths `mock/<name>.jpg`), placeholders otherwise. |
| – | Third parties | All faked: no SMS, no one-time codes, no payments, no maps. |

Other choices made in Phase 0:

- Timestamps (`*_at`) are stored in UTC; business dates and times (pickup day, cutoff) are Europe/Prague and
  computed in PHP only. The API's `time` fields are returned with the Prague offset.
- Admin reset link validity 30 min (admin copy on A02 says 30; the customer reset in phase 3 says 60).
- Password rule: at least 8 characters with a letter and a digit (WA-D13 copy).
- "Přihlásit PINem" (tablet) is hidden until the workshop app (phase 5).
- Admin login lockout message and the "Poslat znovu" toast are not designed; copy from Bragi's proposal.

## Conventions

Code and comments in English, UI copy in Czech. Czech formats: `89 Kč` (NBSP before Kč), 24 h time,
"so 28. 11.", kus/kusy/kusů via `Intl.PluralRules('cs')` (`web/src/lib/format.ts`). No secrets in the
repository: `.env` files are gitignored; `api/.env.example` lists every setting.
