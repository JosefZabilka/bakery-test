# Phase 1 API (reservations, products, pickup times, production)

Base `/api/v1`. JSON in and out; errors are `{"error": {"code", "message", "fields"?, …}}` with Czech
messages. Every POST/PUT/PATCH/DELETE needs the CSRF pair (`bakery_csrf` cookie from `GET /csrf` echoed in
`X-CSRF-Token`) and an allowed `Origin`. Dates are `YYYY-MM-DD` (Europe/Prague), moments ISO 8601 with
the Prague offset (`2026-11-27T18:00:00+01:00`), money whole Kč. All "today / cutoff / deadline" logic is on
the server; the clients only display it.

## Rules

- **Bookable days**: tomorrow … today + `days_ahead` (7), open weekday (opening hours + at least one window),
  not a closed day, and before the cutoff: `order_cutoff` (18:00) **the day before**, Prague wall-clock time
  (DST-safe). Staff (phone, edits) may book any open day from today on.
- **Stock**: remaining = the day's limit (one-day override, else the product's default; `null` = no limit) −
  pieces in active reservations (`new`, `confirmed`, `picked_up`; web + phone). A product is available on its
  baking days or on a day with a one-day override. Nothing is cached or trusted from the client.
- **Windows**: capacity = max active reservations per window and day. Staff may overbook a full window
  (`allowWindowOverbook: true`), never the stock.
- **Concurrency**: create/edit/restore lock the product rows (ascending id) and then the window row
  (`SELECT … FOR UPDATE`, READ COMMITTED) before counting, so parallel submits run one after another
  (`tests/Integration/ConcurrencyTest.php` proves it with parallel processes). Deadlocks are retried.
- **Self-cancel deadline** `cancel_until`, stored on the order at submit/edit: pickup rule (1 day before,
  18:00) and, for a large order (≥ 20 pieces or ≥ 1 500 Kč), the large rule (2 days before, 18:00); the
  earliest wins, never after the window start; `null` when self-cancel is off. Rule changes affect new orders only.
- **Signed link** `/o/{number}?t={token}`: `k1.` + base64url HMAC-SHA256 (`ORDER_LINK_SECRET`) over the
  reservation id and the order's e-mail. Not stored, read + cancel only, valid until 30 days after pickup.
  Key rotation: `ORDER_LINK_KEY_ID` + `ORDER_LINK_OLD_SECRETS`.
- **E-mails** (outbox, same transaction): E02 on create (web and phone with e-mail), E07 on staff edit of
  items/day/window and on restore, E07b on cancel (staff or customer). E02/E07 carry `{order_url}`,
  `{cancel_url}` (= order URL + `&zrusit=1`), the ZRUŠENÍ OBJEDNÁVKY box and the Storno text.
- **Audit**: every staff change (reservations, products, limits, settings, closed days, estimates) and the
  customer cancel go into `audit_log` with before/after.

## Public (website)

| Method | Path | Notes |
|---|---|---|
| GET | `/public/settings` | `shop` (name, address, phone, phoneHref, webUrl), `openingHours`, `ordering` {cutoffTime, cutoffDaysBefore, daysAhead}, `selfCancel` {enabled, rule, largeRule, largeOrder}, `now` |
| GET | `/public/days` | `days[]` {date, weekday, open, closedReason, note, bookable, soldOut, orderDeadline, cancelUntil (small order)}, `firstBookable` |
| GET | `/public/products?date=&category=` | `date` defaults to the first bookable day; `products[]` {id, name, slug, category, description, weightG, priceCzk, photo, bakingDays, remaining (null = no limit), availability `available\|last (≤ 5)\|sold_out\|not_baked`} |
| GET | `/public/pickup-windows?date=` | `windows[]` {id, start, end, capacity, used, free, state `free\|full`}, `allFull`, `nextFreeDay` |
| POST | `/public/cart/validate` | `{date, items: [{productId, qty}], windowId?}` → `cart` {lines[] with requested/qty/remaining/issue `reduced\|sold_out\|not_baked\|unavailable`, items (adjusted), pieces, totalCzk, changed, window, windowFull}, `bookable`, `large`, `cancelUntil`, `selfCancelEnabled` |
| POST | `/public/reservations` | header `Idempotency-Key` (8–100 chars `[A-Za-z0-9_-]`); body `{date, windowId, items, customer: {name, email, phone?}, note?}` → 201 `reservation` {number, status, pickupDate, window, items, pieces, totalCzk, cancelUntil, cancelState, token, orderUrl, cancelUrl, icsUrl}. 409 `stock_changed` / `window_full` with `cart` (adjusted) + `windows`; 409 `day_unavailable`; 422 `validation_failed` (`fields`: `items`, `customer.name`, `customer.email`, `customer.phone`, `note`, `windowId`, `date`); 422 `idempotency_mismatch`. Same key + same body → the stored 201 again. |
| GET | `/public/reservations/{number}?t=` | guest detail: `reservation` (+ `cancelState` `allowed\|deadline_passed\|disabled\|cancelled\|picked_up`, `cancelSource`, `cancelledAt`), `shop`. 404 `invalid_link` (wrong/missing token or unknown number), 410 `link_expired`. Sends `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow`, `Cache-Control: no-store`. |
| GET | `/public/reservations/{number}.ics?t=` | "Přidat do kalendáře" |
| POST | `/public/reservations/{number}/cancel` | `{t}` → 200 `reservation`, `alreadyCancelled` (true for a repeat). 409 `deadline_passed` / `already_cancelled` / `picked_up` with the current `reservation`; 404/410 as above; 429 after 10 tries per IP + number in 10 min. |

## Admin (staff session; permission per route)

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/admin/reservations?date=&range=day\|week&q=&status=` | reservations.view | `reservations[]`, `counts` {new, confirmed, picked_up, cancelled, total}, `windows` (day range), `from`, `to`. `q` matches number, name, e-mail, phone digits. |
| GET | `/admin/reservations/{id}` | reservations.view | + `history[]` {action, from, to, actor `staff\|customer\|system`, staffName, at}, `cancelState`, `cancelUntil`, `cancelSource` |
| POST | `/admin/reservations` | reservations.manage | phone order: `{date, windowId, items, customer: {name, phone?, email?}, note?, allowWindowOverbook?}` → 201, status `confirmed`. Same 409s as the web. |
| PATCH | `/admin/reservations/{id}` | reservations.manage | any of `items`, `date`, `windowId`, `note`, `customer`, `allowWindowOverbook`; 409 `not_editable` for picked up/cancelled |
| POST | `/admin/reservations/{id}/confirm` · `/hand-over` · `/cancel` `{reason?}` · `/restore` · `/undo` | reservations.manage | undo reverts the last confirm / hand-over / cancel within 15 min (409 `nothing_to_undo`); hand-over queues E08 (phase 3), held back for those 15 min and withdrawn by the undo; restore needs the pieces still free (409 `stock_unavailable`) |
| GET | `/admin/customers/lookup?phone=\|email=` | reservations.view | known customers for prefill |
| GET | `/admin/production?date=` | production.view | default tomorrow; `products[]` {productId, name, category, reserved, estimate, total, orders[]}, `totals` |
| PUT | `/admin/production/{date}/estimates` | production.manage | `{items: [{productId, qty}]}`, qty 0 removes |
| GET | `/admin/products?category=&q=&deleted=1` | products.manage | `products[]` (+ dailyLimit, visibleOnWeb, bakingDays, bakesToday, photo, deletedAt), `categories[]` with counts, `total` |
| POST / GET / PATCH / DELETE | `/admin/products` · `/admin/products/{id}` | products.manage | fields `name, category (slug), priceCzk, dailyLimit (null = no limit), bakingDays [1–7], visibleOnWeb, description, weightG`; DELETE = soft delete (undo with restore); the limit can't drop below what's reserved on a coming day |
| POST | `/admin/products/{id}/restore` | products.manage | |
| POST | `/admin/products/{id}/photo` | products.manage | multipart `photo` (JPG/PNG, ≥ 1200 × 900, ≤ 10 MB) + optional `crop` JSON {x, y, width, height} (4:3, source px); stored as AVIF + WebP + JPEG at 600 and 1200 px; `photo` {src, width, height, sources: {avif, webp, jpg} srcsets} |
| PUT | `/admin/products/{id}/limits/{date}` | products.manage | `{limit: int\|null}` one-day limit (also opens a non-baking day), `{reset: true}` back to default |
| GET / PUT | `/admin/settings/pickup` | pickup.manage | `openingHours[]` {weekday, open, close}, `windows[]` {id?, weekday, start, end, capacity}, `cutoffTime`, `daysAhead`, `selfCancelEnabled`, `selfCancel` / `largeSelfCancel` {daysBefore 0–14, time HH:MM}. Validates overlaps, windows inside opening hours, deadline not after the first window. Removed windows are soft-deleted. |
| GET / POST / DELETE | `/admin/closed-days` · `/admin/closed-days/{date}` | pickup.manage | POST `{date, note?}` → `closedDay` with `reservations` already on that day (warn, they are not cancelled) |

## Dev data

`make seed` adds demo reservations for today and the next open days (web + phone, confirmed, picked up,
one cancelled by the customer) through the real services, so E02/E07b land in Mailpit. Mock product
photos (Pixabay, 800 px, `api/db/seeds/mock-photos/SOURCES.md`) are copied to `api/public/media/mock`.
