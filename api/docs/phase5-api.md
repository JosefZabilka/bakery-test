# Phase 5 API – Výroba, Velké objednávky, workshop app, E04

All routes are under `/api/v1`, JSON. Admin routes: staff session cookie + `X-CSRF-Token` on unsafe calls and the
permission named below (403 `forbidden`). Workshop routes: the device's own PIN session (cookie `bakery_workshop`) +
`X-CSRF-Token`; a staff session opens no workshop route and the device session opens no admin route (401).
Errors: `{error: {code, message, fields?, …}}`. Times are ISO 8601 in Prague time.

## Statuses

| Status | Czech | How it is reached |
|---|---|---|
| `new`, `confirmed` | Nová, Potvrzená | phase 1 |
| `in_production` | Ve výrobě | first tick (Upečeno or Zabaleno) on any item |
| `ready` | Připravená | every item Zabaleno (automatic, E04), or «Připravená» by hand (owner's override, E04) |
| `picked_up` | Vydaná | «Vydat», now also from Ve výrobě / Připravená |
| `cancelled` | Zrušená | phase 1 |
| `cancelled` + `cancel_source = no_show` | Nevyzvednutá (Q17) | «Nevyzvednutá» after the pickup window ended |

Automatic steps (`Production\OrderStatusSync`, in the same transaction as the tick or edit):
- Nová/Potvrzená → Ve výrobě at the first tick; → Připravená directly when the first tick already packs everything.
- Ve výrobě → Připravená when every item is packed (history `ready_auto`, E04 queued).
- Připravená → Ve výrobě when an item is un-packed (undo, part reopened, staff changed a quantity), history
  `ready_reopen`, a still-held E04 withdrawn. A Připravená set by hand (`ready_manual`) is not reverted by ticks.
- Ve výrobě → the status before production when no item has progress left (`production_reset`).

History actions added: `production_start`, `ready_auto`, `ready_reopen`, `production_reset`, `ready_manual`, `no_show`.
Device steps are written with actor `system` and the note «Dílna – <pekař>»; admin steps with the staff user.

**Nevyzvednutá is stored as `cancelled` + `cancel_source no_show`**, so Statistiky (phase 4) count it under
`cancellations.byReason.no_show` with no change, and stock/window capacity are free again. Admin views add
`displayStatus` (`no_show` for it, else `status`); the list filter `?status=no_show` and `counts.no_show` exist, and
`status=cancelled` / `counts.cancelled` now exclude no-shows.

**Website and customer endpoints keep the four known statuses**: `/public/reservations/…` and `/me/reservations…`
answer `status: confirmed` plus `stage: in_production | ready` for the two new ones, so the current web keeps
showing «Potvrzená» until it uses `stage`. Self-cancel and self-edit stop once baking started
(`cancelState: deadline_passed`); staff can still cancel or edit.

## Admin – Rezervace and Výroba

| Endpoint | Permission | Notes |
|---|---|---|
| `GET /admin/reservations?date=&range=&status=&q=` | `reservations.view` | Rows gain `displayStatus`, `large` (Velká), `progress` and `parts` (`{total, done}`, null when not split: «části 1/3»); `status` accepts `in_production`, `ready`, `no_show`; `counts` has every status. |
| `GET /admin/reservations/{id}` | `reservations.view` | Adds `large` and `production` (block below). |
| `POST /admin/reservations/{id}/ready` | `reservations.manage` | Připravená by hand from Nová/Potvrzená/Ve výrobě; sends E04. Undo (`/undo`) reverts it and withdraws the held E04. |
| `POST /admin/reservations/{id}/no-show` | `reservations.manage` | Only after the window's end (409 `window_not_over`). No e-mail. A repeated call changes nothing. `/undo` (15 min) puts it back as it was, without a stock check; later «Obnovit» works as for a cancel. |
| `POST /admin/reservations/{id}/hand-over` | `reservations.manage` | Now also from Ve výrobě / Připravená. A still-held E04 is withdrawn (picked up within its hold). |
| `PATCH /admin/reservations/{id}` | `reservations.manage` | Also allowed in Ve výrobě / Připravená. Items are updated in place (ids, parts and progress survive); a line whose quantity changes goes back to K upečení with `version + 1`, so queued workshop ticks against it become conflicts. |
| `GET /admin/production?date=` | `production.view` | Per product: `reserved` (all active orders), `large` (of which in large orders), `regular`, `estimate` + `estimateSource` (`manual` = saved for the day, `average` = average of the saved values of the last 4 same weekdays, `none`), `average`, `total` = reserved + estimate, `baked` / `packed` pieces (Upečeno x / y), `orders[]` with `large`, `baked`, `packed`, `items[{id, qty, status, version, part{id,name}}]`. Totals add `large`, `baked`, `packed`; `averageWeeks: 4`. |
| `PUT /admin/production/{date}/estimates` | `production.manage` | `{items: [{productId, qty}]}`: a saved value (0–9999, **0 included**) wins over the average; `qty: null` removes the day's value («Vrátit průměr»). |
| `PUT /admin/production/{date}/estimates/{productId}/baked` `{baked: bool}` | `production.manage` | Phase 5b: the shop-estimate sub-row ticked as Upečeno for that day (idempotent). Rows gain `estimateBaked`, totals `estimateBaked` (pieces); the admin counts them into Upečeno x / y. Returns the day. Table `production_estimate_bakes` (migration 20261128000008). |
| `GET /admin/production/bakers` | `production.view` | «Peče: …» on Výroba › Režim pro dílnu: the same list as `/workshop/bakers`. |

`production` block (admin detail, large orders, workshop detail):
`{large, split, parts: [{id, name, dueTime "HH:MM"|null, baker{id,name}|null, items[], progress}], unassigned: items[], progress}`
with item `{id, productId, name, qty, partId, status: to_bake|baked|packed, version, doneBy{id,name}|null, doneAt}` and
progress `{items{done, baked, total}, pieces{packed, baked, total}, percent, done}` ("N z M hotovo" counts item rows).
Parts are sorted by due time (no time last), then by the order they were sent.

## Velké objednávky (V01–V06)

"Velká" uses the one threshold of phase 4 (`GET/PUT /admin/settings/large-orders`, defaults 20 ks or 1 500 Kč, Q22):
pieces ≥ minQty **or** total ≥ minTotalCzk. Any order can be split; the admin offers it for large ones.

| Endpoint | Permission | Notes |
|---|---|---|
| `GET /admin/large-orders?date=` (default today) | `production.view` | `{date, threshold, orders: [{id, number, customerName, channel, fulfilment, window, status, pieces, totalCzk, note} + production block], counts{total, split, notSplit, ready}}`. `split: false` = V04 «zatím nerozdělená». No e-mail/phone. |
| `PUT /admin/reservations/{id}/parts` `{parts: [{id?, name, dueTime?, bakerId?, items: [{itemId, qty?}]}]}` | `production.manage` | Replaces the split (V06). Every item row must be assigned exactly once; `qty` splits one line into two parts (Q16): the first share keeps the row and its progress, further shares become new rows of the same product and price. `parts: []` removes the split and merges such rows back. Parts sent with `id` keep it, others are deleted. 422 fields `parts.N.name` (1–60 chars, unique without case), `parts.N.dueTime` (HH:MM), `parts.N.bakerId`, `parts.N.items(.M)`; 422 with `items: [{itemId, name, qty, assigned}]` when items are missing or over-assigned. 409 `not_editable` for handed-over/cancelled orders. Audit `reservation.parts`. Returns `{production}`. |
| `POST /admin/items/{id}/status` `{status: to_bake|baked|packed, expectedVersion?, bakerId?}` | `production.manage` | V01 item rows. 409 `qty_changed` / `order_closed`, 404 `item_removed`, each with the current `item` and `order`. |
| `POST /admin/parts/{id}/done` / `reopen` `{bakerId?, clientEventId?, expectedVersions?}` | `production.manage` | «Část je hotová» (every item → Zabaleno) / «Vrátit do výroby» (→ K upečení). Returns `{part{id, items, progress}, results[]}` (results as for ticks). |

Customers, e-mails, edits and stock see a split line as one line: `ReservationRepository::items()` sums rows per product.

## Workshop app (T01–T16, TM01–TM15)

### PIN sign-in

| Endpoint | Notes |
|---|---|
| `POST /workshop/auth/pin` `{pin: "2580"}` (CSRF pair, no session) | 200 `{device{id,name}, bakers[], csrfToken, expiresAt}` + cookies `bakery_workshop` (HttpOnly, Lax, 30 days sliding) and a rotated `bakery_csrf`. 422 not 4 digits (not counted). 401 `pin_invalid` `{attemptsLeft, warning}`; `warning` from the 3rd wrong PIN (message «Zbývají 2 pokusy…»). The 5th wrong PIN locks the device for 5 minutes: 423 `pin_locked` `{lockedUntil, retryAfterSeconds}`, also for the right PIN until then. 409 `pin_not_set` until the owner sets one. |
| `GET /workshop/auth/session` | Always 200: `{device|null, pin{set, lockedUntil, retryAfterSeconds}, csrfToken?}` (the PIN screen's countdown after a reload; rebinds a lost CSRF cookie). |
| `POST /workshop/auth/logout` | 204, «Odhlásit tablet/telefon». |

The counter lives on the device row and is checked under a row lock (parallel guesses can't pass it). Setting a new
PIN in Uživatelé (`PUT /admin/workshop/pin`) signs every device out. The PIN is never logged; audit
`workshop.sign_in`, `workshop.locked`, `workshop.sign_out`.

### Lists and detail

| Endpoint | Notes |
|---|---|
| `GET /workshop/bakers` | The picker «Peče: …»: users with role Pekař + free names, each with a `bakers.id`. |
| `GET /workshop/orders?date=&filter=all|in_production|waiting|done` | Today by default (yesterday to +7 days, else 422). Non-cancelled orders by pickup time: `{id, number, pickupDate, customerName, fulfilment, window, status, pieces, hasNote, large, progress, group}`, `counts{all, in_production, waiting, done}`, `serverTime`. Groups: Ve výrobě, Čekají (Nová/Potvrzená), Hotové (Připravená/Vydaná). No e-mail or phone on the shared device. |
| `GET /workshop/orders/{id}` | `{order: {…row, note, large, parts, unassigned, nextOrderId, serverTime}}` («Další objednávka» = next unfinished order of the day). 404 for cancelled orders. |

### Ticks – `POST /workshop/ticks`

Body `{events: [{clientEventId, itemId, action: baked|packed|undo, expectedVersion, bakerId?, clientTime?}]}`, max 100.
Answer (always 200 for a well-formed batch): `{results: [{clientEventId, itemId, result: ok|conflict|invalid, code,
message, replayed, item, order{id, status, progress}}], serverTime}`, one per event, in the order sent.

- **Idempotent**: `clientEventId` (8–64 chars `[A-Za-z0-9_.:-]`, e.g. a UUID made on the device when the tick happens) is
  unique in `item_progress_events`. The first request that carries it applies (or refuses) the event and stores the
  outcome; every later request with the same id gets that stored outcome with `replayed: true` and changes nothing, in
  any order and in parallel (`ParallelTicksTest`: 6 requests with the same queue → each event applied once). The same id
  for another item or action → `invalid` `event_id_reused`.
- Each event runs in its own transaction (order row locked, then the item), so a conflict never undoes the others.
- `baked`: K upečení → Upečeno (already further: accepted, no change). `packed`: → Zabaleno (the checkbox).
  `undo`: reverts the latest not yet reverted step of this item at its current version («Vrátit» in the toast);
  repeated undos walk back step by step; nothing left: accepted, no change.
- **Conflicts** (T07/TM10, «Označit znovu»), stored and replayed like any outcome, never applied late:
  `qty_changed` (`expectedVersion` ≠ the item's version: staff changed the quantity or split the line),
  `item_removed` (no longer in the order), `order_closed` (handed over, cancelled, Nevyzvednutá). The result carries the
  item's current state; the device sends a new event with the new version.
- `bakerId` from the picker is stored as `doneBy` (name snapshot); an unknown id (list changed while offline) is dropped
  and the tick still counts. `clientTime` is stored for information only.
- 422 only when `events` is not a non-empty list ≤ 100; a bad single event is `invalid` with `validation_failed`.

`POST /workshop/parts/{id}/done|reopen` `{bakerId?, clientEventId?, expectedVersions?}`: as the admin part action; with
`clientEventId` (8–48 chars) each item's event id is `<clientEventId>:<itemId>`, so it replays safely too.

## E04 Připraveno k vyzvednutí

Queued in `email_outbox` (template `E04`, `ref reservation:<id>`) in the same transaction as the step to Připravená,
only when the order has an e-mail and E04 is on in E-maily (`email_e04_enabled`, default on). It is held
`E04_DELAY_MINUTES` (default 2) so that undoing the last tick, «Vrátit do výroby», an edit, a cancel, a no-show, the undo
of a manual Připravená or a hand-over within the hold withdraws it (`cancelled`) before the mail worker sends it.
Content (v6 layout, Q14 short copy, Figma 75:10327): subject «Rezervace č. N je připravená k vyzvednutí», preheader
«Vyzvedněte si ji dnes, 7:00–9:00. Platíte až na místě.», highlight box (day + window), Vyzvednutí box (number, where,
payment with amount, phone link), items with total, button «Zobrazit rezervaci» (signed order link), plain-text part.
`EmailLayout` gained the `highlight` block (accent/crust-subtle box, Georgia 28/34, t941).

## Tables (migration 20261128000007)

- `reservations.status` enum + `in_production`, `ready` (appended).
- `order_parts` (reservation_id, name, due_time, baker_id → bakers, sort).
- `reservation_items` + `part_id`, `progress_status` (to_bake|baked|packed), `done_by` → bakers, `done_by_name`, `done_at`,
  `version`; the unique (reservation_id, product_id) is replaced by an index (reservation_id, part_id) for Q16.
- `item_progress_events` (item_id without FK, reservation_id, action, from/to, applied, result, conflict, item_version,
  expected_version, baker, device_id, staff_user_id, client_event_id UNIQUE, client_time, server_time, reverted_at):
  the log of every tick (the audit of production progress).
- `workshop_sessions` (device_id, token/csrf hashes, ip, user agent, expiry).

Deviation from the plan: `production_estimates` is not filled from history; the average of the last 4 same weekdays is
computed on read (`estimateSource: average`) and saving the day makes it manual. Users with role Pekař get a `bakers`
row on first read of the picker, and saving free names keeps ids of names that stay (so ticks and parts keep their baker).
`down()` merges split rows back before restoring the unique index and maps the new statuses to `confirmed`.

## Not in this task

Admin screens (Výroba P01/P02, V01–V06), the workshop app `workshop/` (PWA, IndexedDB queue) and the website's use of
`stage` come in the next phase-5 tasks. No automatic no-show marking (staff mark it; a cron could do it later).
