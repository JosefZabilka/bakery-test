# Phase 4 API – team, roles, workshop PIN, e-mails, Zprávy, system status, Zákazníci, Statistiky

All routes are under `/api/v1`, JSON, staff session cookie + `X-CSRF-Token` on unsafe calls (see phase 1).
Errors: `{error: {code, message, fields?}}`. Every admin route checks its permission on the server
(403 `forbidden`); hiding a menu item in the admin is never the check. Times are ISO 8601 in Prague time.

## Roles and permissions (U03)

The map lives in `src/Auth/Permissions.php` and is synced into `roles`/`role_permissions` by `A1RolesSeeder`
(`make seed`). It is read-only in the admin (no `PUT /admin/roles/…`): the owner role is locked and the
map is the same on every install.

| Role | Permissions |
|---|---|
| Majitel (locked) | all |
| Vedoucí prodejny | all except `users.manage`, `web.manage`, `system.view`, `workshop.use` |
| Prodavač | `reservations.view`, `reservations.manage`, `production.view`, `messages.view` |
| Pekař | `reservations.view`, `production.view`, `production.manage` |
| Dílna (tablet) | `workshop.use` only |

New in phase 4: `customers.view`, `customers.manage` (block, note), `customers.gdpr` (export, anonymise,
delete), `stats.view`, `stats.export`, `system.view`. Permission changes take effect on the next request
(the session loads them each time).

`GET /admin/roles` (`users.manage`) → `{roles: [{slug, name, locked, invitable, members, permissions[]}], permissions: [{key, label}]}`.

## Uživatelé (U01, U02, U04, U05) – `users.manage` (owner)

| Endpoint | Notes |
|---|---|
| `GET /admin/users` | `{users: [{id, name, email, role{slug,name}, status: active\|invited\|blocked, lastLoginAt, blockedAt, invitation{sentAt, expiresAt, expired}\|null, isSelf}], counts, workshop{name, pinSet, pinChangedAt, pinChangedBy, locked}}` |
| `POST /admin/users` `{email, role, name?}` | 201 `{user}`. Creates an `invited` user and sends the invitation (link 7 days). 409 `user_exists` + `userId` when the e-mail has an account. Role `dilna` is not invitable (422). |
| `PATCH /admin/users/{id}` `{role?, blocked?}` | Block = status `blocked`, sessions revoked at once, open invitations revoked. Unblock → `active` (or `invited` if never accepted). 409 `self_change` for yourself, `workshop_device` for the Dílna account, `last_owner` if the last active owner would go (defence in depth). |
| `POST /admin/users/{id}/resend-invite` | New link, the old one stops working. Max 5/hour/user (429). 409 `not_invited`. |
| `GET /admin/invitations/{token}` (no session) | `{invitation: {email, name, role, expiresAt}}` for the accept page; 410 `invitation_invalid`. |
| `POST /admin/invitations/{token}/accept` `{name, password}` (no session, CSRF) | Activates the account and signs in (same response as login). Password rule as staff reset. Single use; 410 when expired/used/revoked. |

Invitation e-mail: template `staff_invitation` (v6 layout, short copy, Q14), link `ADMIN_URL/pozvanka#token=…`.
Only the token hash is stored (`staff_invitations`).

## Dílna (U04 → T01) – `users.manage`

| Endpoint | Notes |
|---|---|
| `GET /admin/workshop` | `{device{…}, bakers[]}` |
| `PUT /admin/workshop/pin` `{pin: "4826"}` | 4 digits as a string; trivial PINs (1234, 0000…) refused. Stored with Argon2id; a new PIN resets failed attempts and the lock. Audit without the PIN. |
| `GET /admin/workshop/bakers` | Picker list: active users with role Pekař (`source: user`) + free names (`source: name`). |
| `PUT /admin/workshop/bakers` `{names: [..]}` | Replaces the free names (max 30, 1–80 chars, no duplicates). |

PIN sign-in on the tablet itself (T01–T03, lockout) comes with phase 5.

## E-maily (N01–N03, N07–N10) – `settings.manage`

`GET /admin/email-templates` → `{templates: [{key, name, trigger, mandatory, enabled, lastSentAt}], allOptionalOff, sending: {mode, connected}}`.
E01/E02/E06/E07 are mandatory; E03/E04/E05/E08 can be switched off. `PATCH /admin/email-templates/{key}` `{enabled}`
saves instantly (the admin's undo sends the old value back); 409 `template_mandatory`.

Storage: setting `email_<key>_enabled` (E08 already read it in phase 3). The senders of E03/E04/E05 (phases 5–6)
must call `EmailTemplates::enabled()`. `lastSentAt` comes from the outbox (E07 includes E07b).

`sending.mode` (`MailServer::mode()`): `smtp` = real server, `mail` = no SMTP server (or «Funkce mail() hostingu»
chosen): the hosting's PHP `mail()`, sendmail when `mail()` is disabled, `simulation` = local catcher
(127.0.0.1/localhost/mailpit or `MAIL_SIMULATION=1`), `off` = no SMTP and neither `mail()` nor sendmail (N07
"odesílání nepropojené": nothing is sent, mandatory e-mails wait in the outbox).

## Zprávy (G01/G02 as the e-mail log) – `messages.view`

`GET /admin/email-log?status=queued|sent|simulated|failed|cancelled&q=&template=E02&page=` → `{messages: [{id, template,
templateName, to{email,name}, subject, status, attempts, error, createdAt, sentAt, nextAttemptAt}], counts, total, page,
perPage: 25, hasMore, sending}`. `sent` rows show as `simulated` while the mode is `simulation`. `q` searches recipient
and subject; `template=E07` includes E07b.

## Stav systému (U06/U07 as a status page, Q12) – `system.view` (owner)

`GET /admin/system-status` → API and DB (version), mail worker (`ok | errors | stalled | not_connected`; stalled = an
e-mail due more than 5 min ago), export worker (`ok | stalled`), last sent e-mail, last web reservation. No keys or
webhooks: web and admin share this API.

## Large-order threshold (Q22) – `settings.manage`

`GET/PUT /admin/settings/large-orders` `{minQty, minTotalCzk}` (integers ≥ 1). One setting (`large_order_min_qty`,
`large_order_min_total_czk`, defaults 20 ks / 1 500 Kč) for Statistiky, the stricter self-cancel deadline and phase 5's
"Velká" flag. An order is large when pieces ≥ minQty **or** total ≥ minTotalCzk.

## Zákazníci (K01–K17, KM01/KM02)

| Endpoint | Permission | Notes |
|---|---|---|
| `GET /admin/customers?state=all\|active\|blocked\|anonymised&orders=any\|none\|1-4\|5plus&q=&sort=last_order\|spent\|orders\|name\|registered&dir=asc\|desc&page=&per_page=10\|25` | `customers.view` | Registered customers only (Q23). Rows `{id, name, initials, email, phone, orders, spentCzk, lastOrderAt, registeredAt, state}` + `counts` per tab (they follow `q` and `orders`, not the tab) + `total, page, perPage, hasMore`. Default sort last order desc (no order last). `q`: name/e-mail without diacritics, phone by digits (≥ 3). |
| `GET /admin/customers/{id}` | `customers.view` | Profile, address, account (created, last login, verified, blocked by), `staffNote`, `metrics{orders, cancelled, spentCzk, averageCzk, lastOrder}`, `canDelete`. Works for guests too (account null). |
| `GET /admin/customers/{id}/orders?page=` | `customers.view` | 10 per page, newest pickup day first, `itemsSummary` ("2 × Rohlík, …"). |
| `GET /admin/reservations?customer_id=` | `reservations.view` | "Zobrazit všechny": every order of the customer in the R01 list shape (max 500). |
| `PATCH /admin/customers/{id}` `{staff_note}` | `customers.manage` | Max 1 000 chars, never in the web profile; audit keeps only the length. |
| `POST /admin/customers/{id}/block` / `unblock` | `customers.manage` | Block: login refused with the wrong-password answer, sessions revoked, web reservations refused also as a guest with that e-mail (403 `account_blocked`); confirmed orders stay. Unblock is the undo. 409 `no_account` / `anonymised`. |
| `POST /admin/customers/{id}/export` | `customers.gdpr` | 202 `{job, jobId}` → poll `GET /admin/exports/{id}`. |
| `POST /admin/customers/{id}/anonymise` `{confirm_email}` | `customers.gdpr` | See below. 422 when the typed e-mail doesn't match (customer number for customers without e-mail), 409 `already_anonymised`. |
| `DELETE /admin/customers/{id}` `{confirm_email}` | `customers.gdpr` | 204. 409 `has_orders` when any order exists (also cancelled). |

Definitions: orders = non-cancelled reservations filed under the customer; Utraceno = their sum (incl. VAT);
Poslední objednávka = newest `created_at`; state = anonymised (anonymised or closed) > blocked > active.

### Anonymise – what happens, table by table

| Table | Change |
|---|---|
| `customers` | name → "Anonymizovaný zákazník #id", e-mail, phone, staff note → NULL, `anonymised_at/by` set |
| `customer_accounts` | e-mail → `anonymized-<id>@invalid`, password hash and verification → NULL, `closed_at` set (can never sign in) |
| `customer_sessions`, `email_verifications`, `customer_addresses` | deleted |
| `password_resets` (customer), `login_attempts` (customer, by e-mail) | deleted |
| `reservations` (filed under the customer or made with its e-mail) | name → anonymous name, e-mail/phone/note → NULL, customer's own cancel reason → NULL; amounts, items, dates, statuses kept (accounting + statistics) |
| `audit_log` of those reservations | customer block → anonymous name, note and customer cancel reason → NULL |
| `email_outbox` / `email_log` | recipient → `anonymizovano@invalid`, name, subject, bodies and error texts redacted; unsent ones → `cancelled` |
| `idempotency_keys` | stored replies of those orders deleted |
| `export_jobs` | earlier GDPR exports of the customer: file and row deleted |
| `audit_log` | new entry `customer.anonymise` with the customer id and order count only |

Delete (0 orders only) removes the customer, its account (sessions, verifications, addresses cascade), resets,
login attempts, its GDPR exports and redacts its e-mails; audit `customer.delete` with the id only.
`CustomerGdprTest` checks every text column of every table for leftovers after anonymisation.

### GDPR export (K12–K14)

ZIP: `data.json` (everything), `profil.csv`, `adresy.csv`, `objednavky.csv`, `polozky-objednavek.csv`, `emaily.csv`,
`README.txt`. CSV = UTF-8 with BOM, `;`. Includes the staff note (the law requires it). No separate consent records are
stored (terms are accepted with each sign-up/order); the profile says so.

## Export jobs (shared) – the job's type decides the permission

| Endpoint | Notes |
|---|---|
| `GET /admin/exports/{id}` | `{job: {id, type, format, status: queued\|running\|done\|failed\|expired, progress 0–100, fileName, fileSize, error, createdAt, finishedAt, expiresAt, downloadUrl}}` |
| `GET /admin/exports/{id}/download` | The file (attachment). 409 `export_not_ready`, 410 `export_expired`. |

Only the staff user who requested the job sees it (others get 404); it also needs `customers.gdpr` (GDPR) or
`stats.export` (orders). Max 3 open jobs per user (429 `too_many_exports`). Files live in `EXPORT_DIR`
(default `api/var/exports`, outside the web root `api/public`) under random names, mode 0600, and expire 24 h after
they are done. `php bin/export-worker.php` (cron every minute; `--loop` for the dev service) builds queued jobs
(`SELECT … FOR UPDATE SKIP LOCKED`), fails jobs stuck in running for 30 min and deletes expired files and rows.
Failed jobs show "Export se nepodařilo připravit. Zkuste to znovu." (retry = start a new export).

## Statistiky objednávek (S01–S11, SM01) – `stats.view`, export `stats.export`

Every call takes `from=YYYY-MM-DD&to=YYYY-MM-DD&fulfilment=all|pickup|delivery&category=<slug or id>` (range ≤ 3 years).
Rules: revenue = non-cancelled orders, prices incl. VAT, dated by the pickup/delivery day ("na den"), not by creation.
With a category, revenue and pieces count only that category's lines (`unit_price_snapshot × qty`) and an order counts
when it has such a line. "Large" is a whole-order property (threshold above). The previous period has the same
length and ends the day before `from`. `deltaPct` is null when the previous value is 0.

| Endpoint | Response |
|---|---|
| `GET /admin/stats/summary` | `kpis{orders, revenueCzk, averageCzk, pieces, cancelled(+ratePct), largeOrders}` each `{value, previous, deltaPct}`; `fulfilment{pickup, delivery}{orders, sharePct, revenueCzk, averageCzk}`; `cancellations{count, ratePct, lostRevenueCzk, byReason{customer, staff, no_show}}`; `largeOrderThreshold`; `empty`; `deliveryEnabled` (setting `delivery_enabled`, phase 6); `categories[]` for the filter; `range`, `previousRange`. |
| `GET /admin/stats/series?metric=revenue\|orders` | `granularity` day (≤ 62 days) / week (≤ 366, Monday start, first and last bucket cut to the range) / month; `points[{start, end, revenueCzk, orders, closed}]` (closed = closed day / weekday without hours or windows, with no orders). Both measures are in every point. |
| `GET /admin/stats/top-products?by=revenue\|qty&limit=6` | `products[{productId, name, category, qty, revenueCzk, sharePct}]`, totals. |
| `GET /admin/stats/heatmap` | `windows["07:00–09:00", …]`, `rows[{weekday 1–7, cells[{window, orders}]}]` (open weekdays), `max`. |
| `GET /admin/stats/large-orders?page=` | 10 per page, `{id, number, customerName, pickupDate, fulfilment, pieces, totalCzk, status}`; no contact data. |
| `POST /admin/stats/export` `{from, to, fulfilment, category, format: xlsx\|csv, parts: [orders, items, daily]}` | 202 `{job, jobId}`. 409 `no_orders` for an empty range. XLSX = one sheet per part (Objednávky, Položky objednávek, Souhrn po dnech); CSV = one file, a ZIP when several parts. File `objednavky-YYYY-MM-DD-az-YYYY-MM-DD.xlsx\|csv\|zip`. Cancelled orders included with Stav + Zrušil. **No e-mail or phone**; customer = order name or "Anonymizovaný zákazník #id". Text cells starting with `= + - @` get a leading `'`. |

`reservations.fulfilment` (`pickup` default, phase 6 sets `delivery`) and `cancel_source` feed the split and the reasons;
"nevyzvednuto" stays 0 until phase 5 adds Nevyzvednutá.

## Tables (migration 20261128000005)

`staff_invitations`, `staff_users.blocked_at/blocked_by`, `workshop_devices`, `bakers`, `customers.staff_note/anonymised_at/anonymised_by`
(+ index name), `reservations.fulfilment` (+ indexes `(customer_id, status, created_at)`, `(fulfilment, pickup_date)`),
`reservation_items (product_id, reservation_id)`, `export_jobs`. Deviation from the plan: e-mail toggles live in
`settings` (`email_<key>_enabled`) with the catalogue in code instead of an `email_templates` table, and phone search
uses the stored normalised phone instead of a `phone_digits` column.

## Dependencies

`openspout/openspout` 4.x (MIT, streaming XLSX writer; needs ext-zip, xmlwriter, dom, fileinfo). `composer audit`: no advisories.

## Demo (dev)

`make seed` adds `A7DemoCustomersHistorySeeder`: 70 days of past orders and 8 customers (7 with accounts, Karel Veselý
blocked, Jana Dvořáková with a note and address; password `Zakaznik-2026`). Run `make export-worker` (den service
`export-worker`) so exports finish.
