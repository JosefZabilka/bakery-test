# Phase 6 API – Delivery requests (6a)

All routes are under `/api/v1`, JSON, same conventions as `phase5-api.md` (admin: staff session + `X-CSRF-Token` +
the permission named; errors `{error: {code, message, fields?, …}}`; times ISO 8601 in Prague time). No geocoding
and no third-party calls: the delivery area is a list the owner keeps (Q18), slots are 1-hour slots with a
capacity (Q19), payment on delivery.

## Rules (settings keys `delivery_*`)

| Field (API) | Settings key | Default | Rule |
|---|---|---|---|
| `enabled` | `delivery_enabled` | off (dev seed: on) | Off = the website shows delivery as unavailable. |
| `minOrderCzk` «Doručení od» | `delivery_min_order_czk` | 1 500 | 0–20 000 Kč, on the goods total. |
| `feeCzk` «Doprava» | `delivery_fee_czk` | 99 | 0–2 000 Kč. |
| `freeFromCzk` «Zdarma od» | `delivery_free_from_czk` | 3 000 | Must be above `minOrderCzk`; `null` = the fee always applies. |
| `orderDeadline` | `delivery_order_days_before` / `_time` | 1 / 18:00 | 0–14 days before, HH:MM. Its own deadline; the pickup cutoff and days-ahead still apply too. |
| `windowMinutes` «Dovezeme do» | `delivery_window_minutes` | 60 | 15–240: length of the arrival window set by «Na cestě» (E05). |
| `replyWithinHours` | `delivery_reply_hours` | 2 | 1–24: «Potvrdíme e-mailem do 2 hodin», `replyBy` on requests, `overdue` in the list. |
| `cancelDeadline` | `delivery_cancel_days_before` / `_time` | 1 / 12:00 | Customer self-cancel of a delivery order (D11 copy); never later than the general rule (pickup + large-order rules, slot start). |
| `paused` «Doručení dočasně nedostupné» | `delivery_paused` | off | |
| `pausedUntil` «Do kdy» | `delivery_paused_until` | `null` | Date or `null` = «Do odvolání». The pause covers delivery days ≤ that date; from the day after, delivery is on again without a save. |
| `pausedMessage` | `delivery_paused_message` | "" | ≤ 160 chars, shown on the website. |

Deviation from the plan: the plan's `delivery_settings` table is the settings registry instead (same as pickup
rules since phase 1; Statistiky already read `delivery_enabled`). Slots and the area are tables.

## Website

| Endpoint | Notes |
|---|---|
| `GET /public/delivery` | `{delivery: {enabled, available, areaCount, minOrderCzk, feeCzk, freeFromCzk, orderDeadline{daysBefore,time}, windowMinutes, replyWithinHours, cancelDeadline, paused{active, until, resumesOn, message}, area[{id, postcode, city}]}}`. `available` = on, not paused today and at least one area. `paused.resumesOn` = the first delivery day after «Do kdy» (shop open and the weekday has slots; never the closed Monday). `area` = «Kam vozíme» for the cart's «Oblast doručení» dropdown, sorted by town (Czech collation, «Ch» after «H»), then PSČ; `postcode` is 5 digits. `GET /public/settings` carries the same block without `area` as `delivery` (homepage band, cart meter, announcement bar); `areaCount: 0` means the website treats delivery as switched off (no band, no «Doručení od» in the top bar, the cart option disabled). |
| `GET /public/delivery-slots?date=` | `{date, available, reason, orderDeadline, slots[{id, start, end, capacity, free, state: free|full}]}`. `reason`: `disabled`, `paused`, `out_of_range`, `closed`, `deadline_passed`, `no_slots`, `full` (slots still listed). Places are held by pending and accepted requests of active orders. |
| `GET /public/delivery-days` | `{days[{date, available, reason}]}` for every day of the ordering horizon (same days as `/public/days`), with the same `reason` values as delivery-slots (`full` = every slot taken). The checkout calendar «Den doručení» (T-1229) greys out days that aren't `available`; `/public/days` rows also carry `stockOut` (nothing left to sell, pickup windows aside). |
| `POST /public/reservations` | New `fulfilment: "pickup"` (default) `| "delivery"`. Delivery: no `windowId`; `delivery: {areaId, street, houseNumber, note? (≤ 300, for the driver), slotId}` (T-1176: PSČ and Obec of the request come from the area; `street` = «Ulice číslo»). Checks, in this order: 422 fields (`fulfilment`, `delivery.areaId` «Vyberte obec, kam máme pečivo přivézt.», `delivery.street` «Doplňte ulici.» (≤ 120), `delivery.houseNumber` «Doplňte číslo domu.» (≤ 20), `delivery.note`, `delivery.slotId`); 409 `delivery_unavailable` / `delivery_paused` (the owner's message) / `delivery_deadline_passed` / `delivery_day_unavailable` (with `reason` and the rules); stock (409 `stock_changed` as before); 409 `slot_full` (with `slots`); 422 `out_of_area` when `areaId` is not on «Kam vozíme» (deleted meanwhile; field `delivery.areaId`, `area` = the current list); 409 `below_minimum` (`minOrderCzk`, `missingCzk`, `cart`). Created as Nová with a pending request; E02 has the Doručení box. A signed-in customer without a profile address gets this one saved (6c). Staff phone orders can't ask for delivery yet (422 `fulfilment`). |

Reservation views (confirmation, guest page `/public/reservations/{n}`, `/me/reservations…`) gain `fulfilment` and
`delivery` (null for pickup; kept with `stage: declined` after «jen osobně», when `fulfilment` is pickup again, 6c): `{status: pending|accepted|declined, stage: pending|accepted|on_the_way|delivered|declined,
slot{start,end}, feeCzk, address{street, city, postcode}, note, payableCzk (goods + fee), replyBy (pending only), eta{from,to}|null,
deliveredAt}`. «Doručení čeká na potvrzení» (W-M17) = `stage: pending`. `window` of a delivery order is its slot.
`totalCzk` stays the goods total (Statistiky, large-order rule); the fee is only on the request. Customers can't edit
a delivery order (`editState: disabled`, PATCH 409 `not_editable`), self-cancel works until `cancelUntil`.

## Admin

| Endpoint | Permission | Notes |
|---|---|---|
| `GET /admin/settings/delivery` | `delivery.manage` | `{settings{…fields above}, pausedActive, resumesOn, slots[{id, weekday, start, end, capacity}], zones[{id, postcode, city}] (admin order = as saved), pendingRequests (D13 warning), week{from, to, requests, accepted, declined, pending, topDeclineReason} (D11 «Tento týden», delivery days Mon–Sun of this week), options{minOrderCzk{min,max}, feeCzk, windowMinutes, replyWithinHours, pausedMessageMax}, savedAt}`. |
| `PUT /admin/settings/delivery` | `delivery.manage` | Any subset of the fields (the pause toast's «Vrátit» sends just `{paused: false}`), plus optional `slots` and `zones` lists that replace the stored ones (rows with `id` are updated, missing slots soft-deleted, missing zones deleted). Validated on the merged values: 422 fields `minOrderCzk`, `feeCzk`, `freeFromCzk` (≤ minimum), `orderDeadline.daysBefore|time`, `windowMinutes`, `replyWithinHours`, `cancelDeadline.*`, `paused`, `pausedUntil` (D17: in the past, when the pause or its date is saved), `pausedMessage`, `slots.N(.capacity)` (overlap, 1–50), `zones.N.postcode` «PSČ má 5 číslic.» («61600» or «616 00»), `zones.N.city` «Doplňte obec.» (≤ 80) / «Tuhle obec s PSČ už máte.» (same PSČ + Obec ignoring case and diacritics, on the later row); zones are `{id?, postcode, city}` (old `street`/`distanceKm` ignored), an empty list is allowed. Audit `settings.delivery`, `settings_version` + 1. Returns the GET body. |
| `GET /admin/delivery-requests?status=pending|accepted|declined|all&date=` | `reservations.view` | Default `pending` (all days); other statuses from today on unless `date`. Active orders only. `{status, requests[{reservationId, number, customerName, customerPhone, orderStatus, date, pieces, totalCzk, payableCzk, address, distanceKm, note, createdAt, replyBy, overdue, status, stage, slot, feeCzk}], counts{pending, accepted, declined}}`, max 200, by day and slot. |
| `GET /admin/reservations` | `reservations.view` | Rows gain `fulfilment` and `delivery` (tag `{status, stage, slot, feeCzk}`, null for pickup). `window.id` is null for delivery orders. |
| `GET /admin/reservations/{id}` | `reservations.view` | Adds `delivery` (D06): the customer view + `distanceKm`, `decidedBy{id,name}`, `decidedAt`, `declineReason`, `dispatchedAt`, `dispatchedBy`, `deliveredBy`, `windowMinutes`, `actions{accept, decline, dispatch, delivered}` (booleans for the buttons). Kept after «jen osobně» with `status: declined`. |
| `POST /admin/reservations/{id}/delivery/accept` | `reservations.manage` | «Přijmout doručení»: request accepted, Nová → Potvrzená (history `delivery_accept`), **E03**. Repeated: no change. 409 `delivery_decided` after a decline. |
| `POST /admin/reservations/{id}/delivery/decline` `{reason?, windowId?}` | `reservations.manage` | «Odmítnout, jen osobně»: the order stays as pickup in `windowId` (same day), else the pickup window around the slot's start, else the day's first window (may overbook: staff decision); Nová → Potvrzená, cancel deadline by the pickup rules, history `delivery_decline` with the reason, **E07** «Doručení tentokrát nezvládneme… připravíme k vyzvednutí». Allowed while pending or accepted and not yet on the way (409 `delivery_on_the_way`); 409 `no_pickup_window` when the day has no window. |
| `POST /admin/reservations/{id}/delivery/dispatch` `{etaFrom?: "HH:MM"}` | `reservations.manage` | «Na cestě», only on the delivery day (409 `not_delivery_day`) for an accepted request of a confirmed order (409 `delivery_not_accepted`). Arrival window = `etaFrom` (default now rounded up to 5 min) + `windowMinutes`; **E05**. Repeated without `etaFrom`: no change; a new `etaFrom` updates the window and sends E05 again. History `delivery_dispatch` («Dorazí 9:15–9:45»). |
| `POST /admin/reservations/{id}/delivery/delivered` | `reservations.manage` | «Doručeno»: status Vydaná (history `delivered`), a held E04 withdrawn, **E08** held `E08_DELAY_MINUTES` like after «Vydat». `POST …/undo` within 15 min reverts it and withdraws E08. |

Every step answers the reservation detail, locks the order row then the request row, and writes the audit log
(`delivery.accept`, `delivery.decline`, `delivery.dispatch`, `reservation.delivered`). Staff `PATCH` of a delivery
order: items, note and contact as before (the fee follows the new total), day/time 422 `date` («nejdřív doručení
odmítněte»). Cancel, restore and no-show work as for pickup orders; a cancelled order frees its slot place.

Workshop (`GET /workshop/orders`, `/workshop/orders/{id}`): rows gain `delivery` `{status, stage, slot, feeCzk}`
(no address on the shared device); `fulfilment` and `window` (= slot) were there already. Admin Výroba rows already
carry `fulfilment`.

## E-mails

| Key | When | Content (v6 layout, short copy per Q14) | Toggle |
|---|---|---|---|
| E02 | delivery request sent | «Žádost o doručení máme», potvrdíme do N hodin; box DORUČENÍ (number, day + slot, address, «Čeká na potvrzení prodejnou», payment incl. fee), items + «Doprava» line, total with the fee, cancel box + link. | mandatory |
| E03 | accept | Subject «Doručení potvrzeno – objednávka č. N přijede v sobotu» (Figma N03 row), «Doručení je potvrzené», same blocks as E02 (status «Potvrzené») + cancel link (t963). | `email_e03_enabled` |
| E05 | dispatch | Subject «Objednávka č. N je na cestě – dorazí mezi 10:40 a 11:00», highlight box with the window («Kdy dorazíme»), box (number, address, payment with the amount, «Nebudete doma? Zavolejte…»), button «Zobrazit objednávku». | `email_e05_enabled` |
| E07 | decline | «Doručení tentokrát nezvládneme», pickup day + window, «Doprava se neplatí», reason, Vyzvednutí box, cancel link. | mandatory |
| E08 | delivered | «Děkujeme a dobrou chuť», «objednávku č. N jsme vám doručili dnes v 9:30». | `email_e08_enabled` |

All are queued in `email_outbox` (`ref reservation:<id>`) in the step's transaction; the mail worker sends them to
Mailpit locally.

## Tables (migration 20261128000009)

- `reservations.window_id` nullable: a delivery order has no pickup window; `window_start/end` hold its slot.
- `delivery_slots` (weekday, start_time, end_time, capacity, deleted_at).
- `delivery_zones` (postcode, city; «Kam vozíme»). Migration 20261130000002 (T-1176) made street and distance_km
  unused: distance_km became nullable, old values stay in place, rows that differed only by street or by
  case/diacritics of the town were merged into one PSČ + Obec row (requests moved to the kept row). New
  requests store distance_km NULL; the old `delivery_area_km` setting is ignored.
- `delivery_requests` (reservation_id UNIQUE, street, city, postcode, zone_id, distance_km, note, slot_id, delivery_date,
  slot_start, slot_end, fee_czk, status pending|accepted|declined, decided_by/at, decline_reason, dispatched_by/at,
  eta_from/eta_to (UTC), delivered_by/at, created_at, updated_at); indexes (status, delivery_date), (delivery_date, slot_id).
- `down()` gives delivery orders the first pickup window of their weekday before window_id becomes NOT NULL again.

Dev demo: `cd api && vendor/bin/phinx seed:run -s A9DemoDeliverySeeder` (only while there are no slots): delivery
on with the defaults, slots Út–Pá 9–17 and So 8–11 (2 each), area around Lipová 12 (120 00 1.5 km … 150 00 8 km).

## Not in this task

Admin «Doručení» screens (D11–D19), the D06 block and list tags in the admin, the website meter/step 2/band (W-M07,
W-M10, W-M17, W-M53–55, W-D20/21) and the workshop tag in the UI come in the next tasks. Staff phone orders with
delivery, a pickup minimum (mentioned in t921 notes, not in the plan) and an undo of accept/decline are not built.
