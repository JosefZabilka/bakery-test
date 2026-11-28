# Pekárna U Lípy

Reservations for a small bakery: customers reserve bread and pastries for pickup on the website,
staff see the reservations and the bake list in the admin. Development plan: `outputs/t943/phases.md`
(den project "Testovací projekt pekárny"). This repository holds **Phase 0 – foundations**.

| Folder | What | Stack |
|---|---|---|
| `api/` | REST JSON API `/api/v1/…`, mail worker | PHP 8.3+, Slim 4, Phinx, PHPMailer, PHPUnit, PHPStan, php-cs-fixer |
| `web/` | Customer website (Czech) | React 19, Vite, TypeScript, CSS modules |
| `admin/` | Staff admin at `/admin` (Czech) | React 19, Vite, TypeScript, React Router, TanStack Query |
| `workshop/` | Workshop app at `/dilna` for the bakers' shared tablet and phones (Czech, PWA) | React 19, Vite, TypeScript, React Router, TanStack Query; reuses `admin/src/ui` and the API client |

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
make export-worker              # builds GDPR/stats exports every 10 s (cron every minute on hosting)
make web                        # terminal 5: http://localhost:5180 (design kit for now)
make admin                      # terminal 6: http://localhost:5181/admin
make workshop                   # terminal 7: http://localhost:5182/dilna/ (PIN of the Dílna, dev seed 2580)
```

In the den the same commands are services of the `monorepo` subproject (`db`, `mailpit`, `api`,
`mail-worker`, `export-worker`, `web`, `admin`); start them with `start_services`.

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

## Phase 3 API (customer accounts)

Customer sign-up/login/logout (cookie `bakery_customer`, 30 days per device, lock 15 min after 5 failures),
e-mail verification (24 h), forgotten/new password (60 min, signs out other devices), profile `GET/PATCH /me`,
own reservations (`/me/reservations`, incl. phone orders with the same e-mail), self-cancel, edit until the
deadline, "Objednat znovu" and favourites. Blocked/closed accounts can't log in or reserve on the web.
Details: [`api/docs/phase3-api.md`](api/docs/phase3-api.md). Existing DB: `make migrate`.

## Phase 3 e-mails

All customer e-mails go into `email_outbox` inside the transaction of the change; `make worker` sends them with
PHPMailer to Mailpit (http://localhost:8025), nothing leaves the machine. v6 layout, Czech, light mode only
(`color-scheme: light only`); logo and photos come from `web/public/email/` under `WEB_URL`.

| E-mail | When | Link |
|---|---|---|
| E01 Ověřte svůj e-mail | sign-up (welcome + photo), «Poslat znovu» (short) | `WEB_URL/ucet/overeni-emailu#token=…`, 24 h |
| E06 Nové heslo k účtu | «Zapomenuté heslo» | `WEB_URL/ucet/nove-heslo#token=…`, 60 min, single use |
| E02 / E07 | reservation made / changed (web, profile, staff) | «Zobrazit / Zrušit objednávku» = signed link `/o/{n}?t=…` for guests **and** account holders (T-963: no sign-in needed; the page offers the account) |
| E07b | cancelled by the customer (link or profile) or the shop | «Objednat znovu» → `/nabidka` |
| E08 Děkujeme | staff «Vydat» | «Objednat znovu» → `/nabidka` |

E08 is optional: setting `email_e08_enabled` (on; toggled in admin E-maily, phase 4). It waits until «Vydat» can no
longer be undone (`E08_DELAY_MINUTES`, default 15); an undo withdraws it (`email_outbox.status = cancelled`). A
seasonal paragraph + photo come from the settings `email_e08_promo`, `email_e08_promo_image` (file in
`web/public/email/`) and `email_e08_promo_alt`; empty = left out. Declined shop name for the copy:
`shop_name_genitive`, `shop_name_locative`.

### Demo of phase 3

1. `make migrate` (adds `email_outbox.ref`), services running (db, mailpit, api, worker, web, admin).
2. For an instant E08 put `E08_DELAY_MINUTES=0` into `api/.env` (restart the API).
3. On the website (http://localhost:5180): «Registrace» → E01; «Zapomenuté heslo» → E06; reserve while signed in → E02;
   in «Můj účet» change the order → E07, cancel it → E07b. In the admin (http://localhost:5181/admin) «Vydat» on
   a reservation with an e-mail → E08 (undo within 15 min withdraws it).
4. Or all at once from the shell: `OWNER_EMAIL=… OWNER_PASSWORD=… scripts/demo-phase3.sh` (owner login from
   `api/.env`); it prints the Mailpit subjects. Its accounts are `demo-…@example.cz`.

## Phase 4 API (team, settings, Zákazníci, Statistiky)

Uživatelé with e-mail invitations (7 days, accept page sets name + password), block/unblock and role change;
the role → permission map (Majitel, Vedoucí prodejny, Prodavač, Pekař, Dílna) incl. the new `customers.*`,
`stats.*` and `system.view`; the Dílna tablet PIN and baker list; E-maily toggles (E03/E04/E05/E08 optional);
Zprávy (e-mail log with Simulace); Stav systému; Zákazníci (list, detail, note, block, GDPR export / anonymise /
delete); Statistiky objednávek (KPIs vs the previous period, daily/weekly/monthly series, top products, heatmap,
large orders, XLSX/CSV export) and the shared large-order threshold. Exports are async jobs built by
`make export-worker` into `api/var/exports` (outside the web root, 24 h). Details and the GDPR table-by-table list:
[`api/docs/phase4-api.md`](api/docs/phase4-api.md). Existing DB: `make migrate seed` (the seed syncs the new
permissions and adds 70 days of demo history + demo customers; password `Zakaznik-2026`). The admin screens are
described under «Phase 4 admin» below.

Try it without the admin UI (owner session cookie from `POST /api/v1/admin/auth/login`):
`GET /api/v1/admin/customers`, `GET /api/v1/admin/stats/summary?from=<30 days ago>&to=<today>`,
`POST /api/v1/admin/stats/export {"from":…,"to":…,"format":"xlsx","parts":["orders","items","daily"]}` then
`GET /api/v1/admin/exports/{id}` and `/download`.

## Phase 5 API (production, large orders, workshop sync, E04)

Statuses Ve výrobě / Připravená follow the items' ticks (Nevyzvednutá = cancelled + `cancel_source no_show`), Výroba
gets large orders, the 4-week walk-in average and Upečeno x / y, Velké objednávky can be split into parts (one line in
two batches too), and the shared workshop device signs in with its 4-digit PIN and sends idempotent ticks
(`clientEventId`, replays change nothing, `expectedVersion` conflicts when the shop changed a quantity). E04
Připraveno k vyzvednutí goes through the outbox, held 2 minutes for the undo. Details:
[`api/docs/phase5-api.md`](api/docs/phase5-api.md). Existing DB: `make migrate`, then
`cd api && vendor/bin/phinx seed:run -s A8DemoProductionSeeder` (demo PIN `2580` if none is set, free baker names,
a large order split into two parts). The website reads `stage` since phase 5b (below).

Try it: den services `api-t1060` (:8260) + `mail-worker-t1060` + `mailpit`, then
`API=http://127.0.0.1:8260 OWNER_EMAIL=… OWNER_PASSWORD=… bash outputs/t1060/smoke.sh` (owner sets PIN 2580, the device
packs the seeded large order twice, E04 lands in Mailpit http://localhost:8025 after ~2 min).

## Phase 6 website (delivery, 6c)

Website (`web/src/delivery`, `web/src/checkout/DeliveryStep.tsx`, light mode only, Bragi's specs `outputs/t1069` 03–07
with the copy fixes). Everything reads the `delivery` block of `GET /public/settings`; switched off in admin, the site
says nothing about delivery (phase 1/2 look).
- **Delivery meter** in Košík (W-M07), the desktop cart sidebar (W-D03) and the checkout summary (W-D04): below the
  minimum (progress, «Přidejte ještě zboží za …»), reached («Můžete požádat o doručení…», «Od 3 000 Kč vezeme
  zdarma»), paused («…znovu vozíme od úterý 8. 12.», always a real delivery day) and off («Do odvolání»). Live with the
  stepper (polite live region, progressbar). CTA «Pokračovat k převzetí» once delivery is possible.
- **Krok 2 Převzetí**: radio cards «Vyzvednu v pekárně» / «Doručit na adresu» (aria-disabled with the reason when
  below / paused / off). Delivery: «Kam vezeme» (street, PSČ, town, driver note; prefilled from the profile address),
  area check on blur and before continuing (in area / too far with «Vyzvednu v pekárně» / unknown / check failed =
  allowed), day tabs + 1-hour slots (loading, full, deadline passed, closed, error with «Zkusit znovu»), «Doručení je
  žádost», «Doprava» and the total with the fee. Desktop: steps 1–4 in one page, summary switches to Doručení / Kam /
  Doprava, «Odeslat žádost o doručení», delivery cancel line. Server conflicts (paused meanwhile, slot full, out of area,
  below minimum) bring the customer back to step 2 with the message.
- **Potvrzení W-M17** «Doručení čeká na potvrzení» (Kam / Kdy / Zaplatíte incl. the fee, «Sledovat v profilu»,
  «Doručení zrušíte sami do …»).
- **Profile, order detail, guest page**: badges and status lines Čeká na potvrzení / Doručení potvrzeno / Na cestě
  (arrival window) / Doručeno / Jen k vyzvednutí; «Adresa pro doručení» row in the profile (the first delivery fills an
  empty one). Cancel dialog names the delivery.
- **Domů**: «Velké objednávky dovezeme» band with the facts from the rules; paused = badge, the owner's message,
  «Znovu vozíme»; off = without that row. Announcement bar (desktop) «· Doručení od 1 500 Kč» / «· Doručení dočasně
  nedostupné».

API changes in 6c: customer views keep a declined request (`fulfilment: pickup`, `delivery.stage: declined`), a
signed-in customer's first delivery saves the profile address when it is empty, «Vozíme do N km od pekárny».

### Demo of phase 6

Dev DB with `A9DemoDeliverySeeder` (area around Lipová 12: 120 00 = 1.5 km … 150 00 = 8 km). Den services
`api-t1072` (:8272), `mail-worker-t1072`, `web-t1072` (http://localhost:5372), `mailpit` (http://localhost:8025); for
the staff side also an admin Vite against :8272 (see 6b).
1. Domů: the band «Velké objednávky dovezeme» and «· Doručení od 1 500 Kč» in the announcement bar.
2. Put ~300 Kč into the cart: the meter says what is missing; add more until 1 500 Kč: it turns green and the button
   says «Pokračovat k převzetí».
3. Krok 2: «Doručit na adresu», type «Plzeňská 3, 150 00, Praha 5» (too far, «Vyzvednu v pekárně»), then «Vinohradská
   12, 120 00, Praha 2» (1,5 km – sem vozíme), pick a slot, contact, «Odeslat žádost o doručení» → W-M17, E02 in Mailpit.
4. Admin: «Přijmout doručení» → E03; on the delivery day «Na cestě» → E05; «Doručeno» → E08 (the guest page
   `/o/{n}?t=…` from the e-mail shows each status). «Odmítnout, jen osobně» on another request → E07, «Jen k vyzvednutí».
5. Nastavení › Doručení: pause until a date → Domů shows the paused band, the cart «znovu vozíme od …», step 2 the
   disabled card; «Do odvolání» → off; switch delivery off → Domů has no delivery wording.

Automated live run: `OWNER_EMAIL=… OWNER_PASSWORD=… node outputs/t1072/e2e.mjs 9472` with headless Chrome on :9472
(all of the above, E02/E03/E05/E07/E08 in Mailpit, shots in `outputs/t1072/shots`, settings restored at the end);
`outputs/t1072/cleanup.sql` removes its orders.

## Phase 6 admin (delivery screens, 6b)

Admin (`admin/src/features/delivery`, light mode only, Bragi's specs `outputs/t1069` 01, 02, 07):
- **Nastavení › Doručení** (`/doruceni`, Majitel + Vedoucí prodejny = `delivery.manage`): pause «Doručení dočasně
  nedostupné» until a date or «Do odvolání» with a customer message (≤ 160 chars) and the pending-requests warning,
  «Doručení od» / «Kam dovezeme» / fee / «Zdarma od», order and cancel deadlines, «Dovezeme do», reply time, 1-hour
  delivery slots per day with a capacity and the area list (PSČ, street or whole PSČ, km). The right column previews
  the website from the form: homepage band, cart below and above the minimum, paused («Znovu vozíme od úterý 8. 12.»,
  always a real delivery day) and off. States: loading skeleton, load error, field errors with count, saved toast,
  failed save with «Uložit znovu», pause toast with «Vrátit», leave dialog, sticky save bar on phones.
- **Reservation detail** (D06): request box «Zákazník žádá o doručení» → «Přijmout doručení» (E03) or «Odmítnout,
  jen osobně» with a reason (E07); accepted → «Na cestě» on the delivery day with the arrival time (E05) → «Doručeno»
  with undo (E08). Card «Doručení», «Doprava» row and «Celkem k zaplacení při převzetí»; «Potvrdit» waits for the
  decision. The large-order layout shows the same in Předání / Platba.
- **Rezervace**: «Doručení» / «Osobně» tag, «Žádost o doručení» badge with «Vyřídit žádost», chip «Doručení»;
  `?zpusob=doruceni&stav=new` is the «Otevřít žádosti» link. **Workshop list**: icon + «Vyzvednutí» / «Doručení» /
  «Žádost o doručení».

Demo (dev DB with `A9DemoDeliverySeeder`): den services `api-t1071` (:8271), `mail-worker-t1071`, `admin-t1071`
(http://localhost:5271/admin) and `mailpit`.
1. Sign in as the owner, open Nastavení › Doručení: change the fee, save; switch on the pause until a Sunday and watch
   the preview say Tuesday; save, then «Vrátit» in the toast.
2. File a delivery request on the website (or run the E2E below), open Rezervace › chip «Doručení» › «Vyřídit žádost».
3. «Přijmout doručení» → E03 in Mailpit (http://localhost:8025); on the delivery day «Na cestě» → E05; «Doručeno» → E08.
   «Odmítnout, jen osobně» on another request → E07.

Automated live run: `OWNER_EMAIL=… OWNER_PASSWORD=… node outputs/t1071/e2e.mjs 9471` with headless Chrome on :9471
(files three e2e requests, moves one to today for «Na cestě», checks E02/E03/E05/E07/E08 in Mailpit, shots in
`outputs/t1071/shots`); `outputs/t1071/cleanup.sql` removes the e2e orders.

## Phase 6 API (delivery requests, 6a)

Delivery is a request: the website reads the rules (minimum, fee, free from, area, deadline, arrival window, reply
time, pause with «Do kdy» / «Do odvolání»), checks the address against the owner's list of postcodes/streets (Q18, no
geocoding) and offers 1-hour slots with a capacity (Q19). A delivery reservation is Nová with a pending request until
staff accept (E03), decline «jen osobně» (stays as pickup, E07), mark «Na cestě» (E05 with the arrival window) and
«Doručeno» (E08). Rezervace rows, the detail and the workshop list carry a delivery tag. Details:
[`api/docs/phase6-api.md`](api/docs/phase6-api.md). Existing DB: `make migrate`, then
`cd api && vendor/bin/phinx seed:run -s A9DemoDeliverySeeder`.

Try it: den services `api-t1068` (:8268) + `mail-worker-t1068` + `mailpit`, then
`API=http://127.0.0.1:8268 API_DIR=$PWD/api OWNER_EMAIL=… OWNER_PASSWORD=… bash outputs/t1068/smoke.sh` (two requests,
accept / decline, «Na cestě» and «Doručeno»; E02, E03, E05, E07, E08 land in Mailpit http://localhost:8025).

## Phase 5 admin and website stage (5b)

Admin (`admin/src/features/production`, `features/reservations`):
- **Výroba** (P01–P05): per product Rezervace + Velké obj. + Do prodejny = Celkem upéct, Upečeno x / y with a bar and
  a status badge, four metric cards (Celkem upéct, Upečeno, Zbývá with the nearest due time, Velké objednávky). A row
  expands into one line per large-order part, one summed line for the regular reservations and the shop estimate.
  Ticks: the product checkbox bakes everything open (packed items stay Zabaleno), each line ticks on its own, every
  tick has «Vrátit». The estimate is edited per day in its line (empty = 4-week average, «Vrátit průměr»).
  Print = A4 with the large-order parts and a pen box.
- **Režim pro dílnu** (P02, `/vyroba/dilna`): full screen for a tablet, rows per part / pickup window, due-time
  buttons, «Peče: …», Upečeno → Zabaleno, toast with Vrátit.
- **Rezervace**: statuses Ve výrobě / Připravená / Nevyzvednutá (filters, counts, muted rows), «Velká» badge,
  «400 ks · 6 položek · části 1/3» or «nerozděleno», «3 z 6 hotovo», tab «Velké objednávky N» (today + 7 days),
  row menu: Vydat (Ve výrobě), Označit jako připravenou, Nevyzvednuto (after the window), Vrátit stav / Obnovit.
- **Detail**: normal orders get «Označit jako připravenou» and «Nevyzvednuto» (with «Označil(a) … · zákazníkovi se nic
  neposílá»). Large (or split) orders open as V01: progress card, part cards (Část je hotová / Vrátit do výroby,
  item checkbox = Zabaleno, «Označit: Upečeno/Zabaleno», who and when), conflict «Mezitím se změnil počet na N ks» +
  «Označit znovu», V02 success alert + Vydat, V03 offline queue (ticks wait in the browser, «Čeká na odeslání»,
  «Zkusit odeslat», sent on reconnect), V04 info band, V05 skeleton, «Tisk výrobního listu» (A4 per part).
- **Rozdělit na části** (V06 side panel): parts with name / due time / baker, every item to one part, «Rozdělit
  množství» splits one line into batches (sum check), validation as listed in the spec, «Zrušit rozdělení».

API additions for it (`api/docs/phase5-api.md`): `PUT /admin/production/{date}/estimates/{productId}/baked`, `qty: null`
= back to the average (0 is a real value now), `GET /admin/production/bakers`, list rows `parts {total, done}`;
migration `20261128000008` (`make migrate`).

Website: order badges read `stage` – «Pečeme» while baking, «Připravená k vyzvednutí» when packed (guest order page,
profile cards, order detail); an API without `stage` still shows «Přijatá».

### Demo of phase 5

1. Services: `make db mailpit api worker admin web` (den: `db`, `mailpit`, `api-t1063` :8263, `mail-worker-t1063`,
   `admin-t1063` → http://localhost:5263/admin, `web-t1063` → http://localhost:5363). `make migrate` once.
2. Make a large order: on the web reserve ≥ 20 ks (or as the owner: Nová rezervace, e.g. 40 Kaiserka + 20 croissants +
   12 koláčů) for the next open day.
3. **Rezervace › Velké objednávky**: it shows «Velká» and «nerozděleno». Open it (V04) → **Rozdělit na části**: name two
   parts, set times, move items, «Rozdělit množství» on one line → Uložit části.
4. In V01 click «Označit: Upečeno», tick a checkbox (Zabaleno), «Část je hotová». Turn the network off in the browser's
   dev tools and tick again: «Jste offline · Čeká 1 změna»; turn it on → «Zkusit odeslat». When everything is packed
   the order is **Připravená** (V02) and E04 lands in Mailpit (http://localhost:8025) after 2 minutes.
5. **Výroba** for that day: expand a product, type a shop estimate (Enter), tick the product, «Tisk». **Režim pro
   dílnu**: pick «Peče: …», Upečeno → Zabaleno, switch the due-time buttons.
6. A normal order: **Označit jako připravenou** → «Vrátit». A today's order whose window is over: **Nevyzvednuto**.
7. Web: open the order's link from its e-mail (or the profile) → «Pečeme» / «Připravená k vyzvednutí».

Live E2E: `OWNER_PASSWORD=… LARGE=<n> SMALL=<n> LARGE_URL=<order link> node outputs/t1063/e2e.mjs` (headless Chrome
:9463, fresh orders; `outputs/t1063/cleanup.sql` removes them). Shots in `outputs/t1063/shots`.

## Phase 5 workshop app (5c, `workshop/`)

The bakers' app at `/dilna/` (Bragi's specs `outputs/t1062/04-dilna-tablet.md`, `05-dilna-telefon.md`), light mode only,
on the workshop API of `api/docs/phase5-api.md` (device PIN session, no staff login):
- **PIN** (T01–T03, T15, T16, TM01–TM04): 4 cells, keypad (digits + Smazat, hardware keyboard too), sign-in right after
  the 4th digit, «PIN nesouhlasí · Zbývají N pokusy» from the first wrong try, 5-minute lock with a live m:ss countdown
  that survives a reload (warning tone on both devices). A device signed out by the owner's new PIN (or a 401 while
  working) comes back here with «Majitel změnil PIN. Přihlaste se znovu.»; «Odhlásit» ends with the toast «Tablet je
  odhlášený».
- **Layouts**: landscape ≥ 1000 px = top bar + list (400) + detail (T04); portrait 600–999 px = list, then detail full
  width with «← Objednávky» (T12–T14); phone < 600 px (TM05–TM10) with the «Peče» band, no filter chips, action rows
  under the items and a bottom sheet for the baker.
- **List**: today by pickup time, status badge, «3 z 6 hotovo», bar, `cloud_off` when the order has waiting changes;
  filters Vše / Ve výrobě / (Čekají on portrait) / Hotové with counts. Empty day → «Zobrazit zítřek».
- **Detail**: header with Velká badge and the allergy note, progress card («Další termín: Část 2 do 9:30 · zbývají
  3 položky»), parts (open first, done parts collapsed, «Část je hotová» / «Vrátit do výroby», checkbox Off/Mixed/On),
  item rows (checkbox = Zabaleno, optional «Upečeno», «Vrátit», who and when). Every tick gives a 6 s toast with
  «Vrátit». Last item packed → «Připravená», success alert and «Další objednávka: …».
- **«Peče: …»**: popover (tablet) / sheet (phone) «Kdo teď peče?»; the first tick without a baker opens it first; the
  choice stays on the device until logout and goes with every tick (`bakerId`).
- **Offline queue** (`src/sync/queue.ts`): every tick is shown at once and stored in IndexedDB with its own
  `clientEventId`, client time and the item version. The queue is sent in order (ticks as batches of ≤ 100 to
  `POST /workshop/ticks`, part actions to `/workshop/parts/{id}/done|reopen` with `expectedVersions`), on reconnect,
  every 15 s and on «Odeslat teď». The server stores the outcome per event id, so sending again after a lost answer or a
  reload changes nothing. A quantity changed by staff meanwhile comes back as a conflict: danger alert, red row with the
  new quantity, «Označit znovu» (new version). Item removed / order closed: alert + «Rozumím». Logout waits until the
  queue is empty. Sync status: Uloženo HH:MM · Načítám… · Offline · N změny čekají · N změn neuloženo · Nepřipojeno
  (tap = send and reload).
- **States**: loading skeletons (T08/TM11), load error with automatic retry every 30 s (T10/TM13), empty day
  (T09/TM12). PWA: `public/manifest.webmanifest` («U Lípy – dílna», standalone), `public/sw.js` (app shell offline, API
  never cached; registered in production builds only), install hint above the list, Screen Wake Lock while visible,
  midnight switches to the new day.

Shared admin UI changed: `Toast` takes `max` (1 = a new toast replaces the old) and `regionClassName`; `Checkbox` labels
are `position: relative` (the hidden input no longer scrolls the page when it gets focus); icon `backspace`.

Hosting: build with `npm run build -w workshop` and serve `workshop/dist` at `/dilna/` on the same origin as the API
(HTTPS: service workers and Wake Lock need it), with a fallback to `/dilna/index.html` for its routes like `/admin`.
Add a different dev origin (e.g. a tablet on the LAN, `make workshop` listens on all interfaces) to `ALLOWED_ORIGINS`.

### Demo of the workshop app

1. Services: `make db api workshop` (den: `db`, `api-t1065` :8265, `workshop-t1065` → http://localhost:5265/dilna/).
   `make migrate` once; the owner sets the Dílna PIN in admin › Uživatelé (dev seed: 2580).
2. Orders for today: `php outputs/t1065/seed-e2e.php` adds five (a split large order «Ateliér Brno s.r.o.» with two
   parts, «MŠ Kamínky» with an allergy note, a 9-item wedding order) and the bakers Petra Malá / Jakub Mareš;
   `outputs/t1065/cleanup.sql` removes them again.
3. Open the app at tablet size (1180×820) and type a wrong PIN (alert, tries left), then the right one.
4. Open the large order, tap «Upečeno» → «Kdo teď peče?» → pick a name; tick a checkbox → toast → «Vrátit».
   «Část je hotová» collapses the part.
5. Dev tools › Network › Offline: tick two more → «Offline · 2 změny čekají», «Čeká na odeslání», «Odhlásit» is blocked.
   Back online → «Uloženo HH:MM».
6. Conflict: go offline, tick an item, change its quantity in the admin (or SQL), go online → «1 změna neuložena» and
   «Označit znovu».
7. Pack the rest → «Připravená», «Další objednávka». Try portrait (820×1180) and phone (390×844) sizes.

Live E2E: `node outputs/t1065/e2e.mjs` (headless Chrome with `--remote-debugging-port=9465`, workshop Vite :5265,
API :8265, Docker `bakery-db` for the SQL steps; fresh seed first). Shots in `outputs/t1065/shots`.

## Settings layer (goal #32, `api/`)

DB-backed settings for the installable product: a registry of every Nastavení key with neutral defaults
(`api/src/Settings/SettingsSchema.php`), admin `GET/PUT /api/v1/admin/settings/{bakery|appearance|email|web}`,
encrypted SMTP password (`APP_KEY` in `api/.env`), SMTP from the admin when `.env` has no `MAIL_HOST`, a test
e-mail, publishable site keys (`X-Site-Key`) and «Povolené domény» with CORS on the public/customer routes, plus
`brand` in `GET /public/settings`. Details: [`api/docs/settings-api.md`](api/docs/settings-api.md). Existing DB:
`make migrate seed` (adds `site_keys`, `web_traffic` and today's U Lípy values for the new keys).

## Phase 4 admin (users, e-mails, Zprávy, Stav systému, Zákazníci, Statistiky)

Specs: Figma via `outputs/t1053` (Bragi, frames U/N/G/K/S + shell), plan `outputs/t959/phases.md`. Light mode only, Czech.

- **Navigation by role**: the sidebar lists only areas the signed-in role may open (Rezervace, Výroba, Produkty,
  Zákazníci, Statistiky objednávek, Zprávy | Časy vyzvednutí, E-maily, Uživatelé a role, Kategorie na webu, Stav
  systému). A role that opens an area by URL gets «Sem nemáte přístup» and no API call; the API answers 403 anyway.
  Pekař sees Rezervace read-only (no Nová rezervace / Potvrdit / Vydat). `/` leads to the first allowed area.
- **Mobile admin (≤ 767 px)**: 52 px top bar with menu (drawer with the sidebar) or back arrow; lists become cards.
- **Uživatelé a role** `/uzivatele` (U01–U05): users + the workshop tablet row, invite panel (duplicate e-mail error),
  row menu (Změnit roli, Poslat pozvánku znovu, Zablokovat / Odblokovat with «Vrátit»), «Tablet pro dílnu» panel
  (4-digit PIN, free baker names), tab «Role a oprávnění» (read-only matrix from `GET /admin/roles`).
  Invitation link → `/admin/pozvanka#token=…` (name + password, then signed in).
- **E-maily** `/emaily` (N01–N03, N07–N09): 8 templates, Povinný badge, instant toggle + «Vrátit», all-optional-off
  banner, «nic se neodesílá» when no `MAIL_HOST`, loading, error.
- **Zprávy** `/zpravy` (G01, G02): e-mail log with search and status filter (Odesláno / Simulace / Čeká / Nedoručeno / Zrušeno).
- **Stav systému** `/stav-systemu` (owner): API, database, mail and export workers, last web reservation.
- **Zákazníci** `/zakaznici`, `/zakaznici/:id` (K01–K16, KM01–02): tabs with counts, search, orders filter, sort menu,
  pages; detail with metrics, history (→ Rezervace `?zakaznik=<id>` for all orders), staff note, block + «Vrátit»,
  GDPR export (job → download), anonymise / delete (typed e-mail; delete only with 0 orders).
- **Statistiky objednávek** `/statistiky` (S01–S10, SM01): period tabs + date picker, Kategorie (Způsob appears with
  delivery in phase 6), KPIs vs the previous period, bar chart with accessible table, top products, cancellations,
  heatmap, large orders; export dialog (XLSX/CSV, parts) → job with progress → auto-download.

### Demo of phase 4

1. Services, each in its own terminal: `make db`, `make mailpit`, `make api`, `make worker`, `make export-worker`,
   `make admin` → http://localhost:5181/admin (den services: `db`, `mailpit`, `api-t1052` :8252, `mail-worker-t1052`,
   `export-worker-t1052`, `admin-t1052` → http://localhost:5252/admin). `make migrate seed` once.
2. Sign in as the owner (`OWNER_EMAIL` / `OWNER_PASSWORD` from `api/.env`).
3. **Zákazníci**: open Jana Dvořáková → Zablokovat účet → «Vrátit»; write a note → Uložit poznámku; Exportovat údaje →
   wait for «Export je připravený» → Stáhnout. Odstranit osobní údaje shows the typed-e-mail dialog (Ponechat údaje).
4. **Statistiky objednávek**: switch 7 dní / Tento rok, pick «Minulý měsíc» in the date picker, Kategorie: Chléb →
   Zrušit filtry; hover a bar; Exportovat data → XLSX → the file downloads.
5. **E-maily**: switch «Děkujeme» off → «Vrátit». **Zprávy**: search an address.
6. **Uživatelé a role**: Pozvat uživatele (e.g. `pekar@example.cz`, Pekař) → the e-mail lands in Mailpit
   (http://localhost:8025); open its link in a private window, set name + password → the baker sees only
   Rezervace (read-only) and Výroba; `/admin/zakaznici` says «Sem nemáte přístup». Back as the owner: row menu →
   Zablokovat přístup → «Vrátit»; tablet row → Změnit PIN a pekaře.
7. Phone width: open any page at 390 px, use the menu button.

Live E2E: `OWNER_PASSWORD=… node outputs/t1052/e2e.mjs` (headless Chrome on :9452), shots `outputs/t1052/tour.mjs`.

## Phase 1 website (`web/`)

Guest reservation for pickup, light mode only (Figma frames W-M03–W-M16, W-D03–W-D05, WA-M16, G-M/G-D 01–10,
legal W-M57/58, W-D22/23; measured specs in the den outputs t973). Routes: `/nabidka` (offer, `?den=` and
`?kategorie=`), `/kosik`, `/vyzvednuti` and `/kontakt` (mobile steps 2–3; one page W-D04 from 1024 px),
`/potvrzeni`, `/o/{number}?t=` (guest order page; `&zrusit=1` opens the cancel dialog), `/obchodni-podminky`,
`/ochrana-osobnich-udaju`.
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

## Phase 2 website pages (`web/`)

Light mode only; Figma W-M01/02/18–23/46–52/56, W-D01/02/06/07/15–19 (measured specs: den outputs t1023).

- **Domů** `/` (W-M01/W-D01): hero with the poster photo as LCP image and a muted 12 s stand-in loop
  (`web/public/img/hero-loop.mp4`, made from the hero photo; skipped with `prefers-reduced-motion` or Save-Data),
  address bar with an open/closed badge from `/public/home` (Prague time), Co pečeme tiles + «V prodejně také»,
  tomorrow's featured cards (add for that day), Velké objednávky band, Kde nás najdete (storefront photo +
  Google Maps link, no maps API). Anchors `/#co`, `/#velke`, `/#kde` are the header/menu/footer targets.
- **O nás** `/o-nas` (W-M02/W-D02): static copy; the CTA line uses the calendar («Objednávky na sobotu 28. 11.
  přijímáme do dnešních 18:00.»).
- **Co pečeme** `/co-peceme/{slug}` (W-M46–W-M52): lead, facts and tips from the admin (facts are «Label – value»
  rows), products for the next bookable day with «Znovu v …», CTA to `/nabidka?kategorie=…&den=…`, whole-page
  loading skeleton (no layout shift), error with retry + phone, empty «Vánočky teď nepečeme», unknown slug → 404 page.
- **Detail** `/nabidka/{slug}?den=` (W-M18/W-M19/W-D06): gallery, price + Kč/kg, stock badge, day tabs (not-baked
  days hidden, sold-out tabs disabled, a sold-out day moves to the next free one), stepper (min 1 before adding,
  trash at 1 when in the cart), add with «Vrátit» toast, allergens (unknown → «Alergeny vám řekneme v prodejně.»),
  related cards, loading / error / «Tenhle produkt už nepečeme».
- **Hledání**: mobile `/hledat?q=` full screen without header/footer (W-M20–W-M23), desktop dropdown under the
  header field (W-D07, «/» focuses, ↓ to results, Esc closes; its body is lazy-loaded). Server search (diacritics-
  insensitive) for the cart's day, chips «Dostupné na …» + categories filter the results, recent searches (5) in
  `localStorage`, add with «Vrátit» toast, nothing found with 3 suggestions + call, filter-only empty, error.
  «Bez mléka» chip left out: search results carry no allergens.
- Product cards everywhere link to the detail; adding outside the Nabídka moves the cart to that day first
  (server re-check, `useAddToCart`).
- Velké objednávky: pickup copy while delivery is off in admin; phase 6 binds the band to the delivery rules.
  Category tips that promised delivery were reworded in the seeder.
- Stand-in photos (Pixabay, Q21) in `web/public/img` as AVIF/WebP/JPEG at 640/1280 (`<Picture>`).

## Phase 2 SEO and prerender (`web/`)

Public pages are rendered to static HTML at build time; the browser hydrates them and refetches live data.

- `make web-static` (= `npm run build:static -w web`, needs the API: `API_URL`, default `http://127.0.0.1:8180`):
  `vite build`, SSR build of `web/src/entry-server.tsx` (to `web/dist-ssr/`, gitignored), then
  `web/scripts/prerender.mjs` writes `dist/<path>.html` for Domů, Nabídka (shell, stock stays live), O nás, every
  category and every product, both legal pages, plus `404.html`, `spa.html` (shell of client-only pages),
  `sitemap.xml` (all of them) and `robots.txt` (+ `Sitemap:`). Canonical origin = `SITE_URL`, else the shop's
  `webUrl` setting (`https://pekarnaulipy.cz`). The build fails on a page without a unique title/description,
  without exactly one `h1`, with a wrong canonical or invalid JSON-LD.
- Try it: `make web-static && API_URL=http://127.0.0.1:8180 npm run preview -w web` → http://localhost:5180;
  view source of `/`, `/co-peceme/chleb`, `/nabidka/kvaskovy-chleb`, `/sitemap.xml`; `/neco` answers 404.
- Head per page from `usePageMeta` (one source for prerender and client navigation, `web/src/seo/`): title,
  description (≤ 160 chars), canonical, `og:*`, `twitter:card`, JSON-LD: `Bakery` with opening hours (Domů,
  O nás), `Product` with offer (detail), `BreadcrumbList` (category, detail, O nás). Private pages: `noindex`, no
  canonical, no JSON-LD.
- Hydration: the page carries the data it was rendered with (`window.__BAKERY_STATE__`); queries refetch at once,
  so stock, badges and deadlines update right after load. A URL with a query (`?den=`) renders fresh instead.
  Prerendered text is as old as the build: rebuild after menu changes (daily cron on the host is enough).
- Mobile/desktop differences are CSS (`.only-mobile` / `.only-desktop`, `Button fullWidth="mobile"`), not
  `useMediaQuery`, so one HTML fits every viewport without a jump after hydration. Lazy pages get their CSS and
  modulepreload links in the prerendered `<head>` (from Vite's manifest; `PAGE_MODULES` in `entry-server.tsx`).
- Hosting: `web/public/.htaccess` (Apache) serves `<path>.html`, the shell for client-only pages and products newer
  than the build, the 404 page with status 404, 301 for trailing slashes, long cache for `/assets/`, no-referrer +
  no-store for `/o/…`. `vite preview` does the same (`web/src/seo/staticRoutes.ts`).

## Phase 2 admin: Kategorie na webu

`/admin/kategorie-webu` (owner only, `web.manage`; not designed, Q8, built from the kit): cards per category,
side panel with Název, Titulek v prohlížeči (H1 stays the name, as in Figma), Úvodní text, Fakta (≤ 5), Tipy (≤ 5), photo (same rules as products), field errors
from the API, toast after save. Managers see an info state and no menu item.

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
| Q4 | Verified e-mail before an account works? | No: the account works at once, verification only marks the e-mail (phase 3). |
| Q5 | Real data | Mock: 17 products (phase 2 menu) in Chléb / Pečivo / Sladké / Vánočka, address "Lipová 12", phone +420 601 234 567, sender objednavky@pekarnaulipy.cz, cutoff 18:00 the day before, 7 days ahead. |
| Q6 | Guest cancel link | Signed link `/o/{number}?t=` (read + Zrušit) since phase 1; accounts in phase 3 see the same orders in the profile. |
| Q7 | "Upravit" a reservation | Customer edits day, window, items and note until the self-cancel deadline (`PATCH /me/reservations/{number}`). |
| Q8 | Category texts | Title, lead, up to 5 facts and 5 tips + photo per category, edited in a small admin form (owner). |
| Q9 | Product detail | Description (≤ 500) and the 14 EU allergens by number; null = not filled in yet. |
| Q10 | Undesigned pages | Built from existing components (week view = list grouped by day). |
| Q11 | Phone orders in the profile | Matched by e-mail (and by the account's customer). Manual linking is not built in phase 4 (Zákazníci shows orders filed under the customer). |
| Q12 | Zprávy, Propojení s webem | Zprávy = e-mail log; U06/U07 = read-only Stav systému (owner only). |
| Q13 | Legal texts | Placeholder text, clearly marked (phase 1). |
| Q14 | System e-mails | v6 layout with short copy (staff password reset, staff invitation). |
| Q22 | Large-order threshold | One setting for Statistiky, self-cancel and phase 5's "Velká": ≥ 20 ks or ≥ 1 500 Kč. |
| Q23 | Guests in Zákazníci | List shows registered customers only; the detail and the GDPR endpoints also work on a guest's customer id. |
| Q15 | "Velká" threshold | The phase 4 setting (Q22) is used for the flag too. |
| Q16 | Part of one line in another part | Splitting takes `{itemId, qty}`: one line can go into two parts (two rows of the same product; customers still see one line). |
| Q17 | "Nevyzvednutá" | Phase 5: staff mark it after the pickup window (stored as cancelled + `cancel_source no_show`, no e-mail, undo 15 min). No automatic marking. |
| Q18 | Delivery distance check | No geocoding: the owner keeps a list of postcodes (or streets of a postcode) with their distance from the shop; the radius setting decides which are in. |
| Q19 | Who delivers, payment | The shop delivers; payment on delivery; 1-hour slots with a capacity per weekday. Delivery fee is kept on the request (`totalCzk` stays the goods total). |
| Q20 | SMTP account | PHPMailer → Mailpit (127.0.0.1:1025) only. Real SMTP = set `MAIL_*` in `.env` after the decision. |
| Q21 | Photos | Pixabay stand-ins from `outputs/t922/photos` (seed paths `mock/<name>.jpg`), placeholders otherwise. |
| – | Third parties | All faked: no SMS, no one-time codes, no payments, no maps. |

Phase 6 website defaults (open points of `outputs/t1069`, until the owner decides):

| Point | Default used |
|---|---|
| Delivery switched off in admin | The website hides delivery entirely (no meter, no card, phase 2 band, no announcement suffix). Admin's preview shows «off» for it; the website's «off» texts are for «Do odvolání». |
| Address field | Three fields (Ulice a číslo / PSČ / Město) instead of Figma's one «Ulice a číslo, město»: the area list is by postcode (Q18). |
| Delivery day | Same day tabs as pickup above the slots; a day the delivery can't make shows why (deadline passed / not delivering / full) instead of disabling the tab. |
| «Upravit» of a delivery order | Not offered (the API refuses customer edits of delivery orders); «Zrušit objednávku» stays until the delivery cancel deadline. Edits of pickup orders stay pickup. |
| Meter text below the minimum | Admin preview wording («…, nebo si objednávku vyzvedněte osobně.») so web and admin match (fix 8). |
| W-M17 «Kdy» | «Út 1. 12., 9:00–10:00» (fix 13); e-mail line «Shrnutí jsme poslali na …» added (Bragi's proposal). |
| Paused band | «Potvrzení» row dropped while paused; empty owner message → «Doručení je teď dočasně nedostupné. Objednávku si můžete vyzvednout v prodejně.» |
| «převzetí» vs «vyzvednutí» | «Platíte až při převzetí» once delivery is on (fix 15); with delivery off the phase 1 «vyzvednutí» stays. Footer and legal texts unchanged. |
| Profile address | Shown while delivery is on (or one is saved); the first delivery of a signed-in customer fills an empty one. |
| Delivery cancel deadline in the checkout | Own rule (1 day before 12:00) or the general rule, whichever is earlier (same as the API). |
| Driver note | Max 200 characters on the web (API allows 300). |
| Mobile announcement bar | No delivery suffix (Phase 1 decision: short bar on phones). |

Other choices made in Phase 0:

- Timestamps (`*_at`) are stored in UTC; business dates and times (pickup day, cutoff) are Europe/Prague and
  computed in PHP only. The API's `time` fields are returned with the Prague offset.
- Admin reset link validity 30 min (admin copy on A02 says 30; the customer reset in phase 3 says 60).
- Password rule: at least 8 characters with a letter and a digit (WA-D13 copy).
- "Přihlásit PINem" (tablet) on the admin login opens the workshop app at `/dilna/` (phase 5c; `VITE_WORKSHOP_URL` overrides it in dev).
- Admin login lockout message and the "Poslat znovu" toast are not designed; copy from Bragi's proposal.

## Conventions

Code and comments in English, UI copy in Czech. Czech formats: `89 Kč` (NBSP before Kč), 24 h time,
"so 28. 11.", kus/kusy/kusů via `Intl.PluralRules('cs')` (`web/src/lib/format.ts`). No secrets in the
repository: `.env` files are gitignored; `api/.env.example` lists every setting.
