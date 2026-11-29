# Prodej na prodejně – API (T-1104 / T-1106)

Walk-in sales: what a customer bought at the counter and took away. Design: Figma section 18 (`193:16915`),
spec `outputs/t1104/store-sale-spec.md`.

## Data

A sale is a row in `reservations` with `channel = 'store'`, `status = 'picked_up'` (admin `displayStatus` = `sold`,
«Prodáno»), `customer_id` NULL, `customer_name` «Prodej na prodejně», `window_id` NULL and
`window_start = window_end` = time of the sale (Prague). `pickup_date` = day of the sale, `created_by` = staff user.
Items are stored `packed`. A void sets `status = 'cancelled'`, `cancel_source = 'staff'`.

Because `picked_up` is an active status, a sale counts against the product's daily limit (`Catalog\Stock`) like any
web or phone order, and Statistiky / exports see it as a handed-over order (export «Kanál» = «Prodejna»).
Migration `20261129000001_add_store_sales`.

## Endpoints (permission `reservations.manage`)

| Method | Path | |
|---|---|---|
| GET | `/admin/store-sales` | today's products baked today (`limit`, `used`, `remaining`, category), categories with any, `today {count, totalCzk, recent[3]}` |
| POST | `/admin/store-sales` | `{items: [{productId, qty}], overLimit?: [{productId, qty}]}`, header `Idempotency-Key` → 201 `{sale, today}` |
| GET | `/admin/store-sales/{id}` | `{sale}` |
| PUT | `/admin/store-sales/{id}` | same body as POST; replaces the lines of a sale that is not voided → `{sale, today}` |
| POST | `/admin/store-sales/{id}/void` | idempotent → `{sale, today}` |

`sale` = `{id, number, date, time, status: sold|cancelled, items, pieces, totalCzk, limitRaised: {productId: n}, createdBy: {name, female}|null}`.

Errors: 409 `limit_reached` `{productId, name, remaining, requested, limit}` when a line needs more than the limit has
left and `overLimit` for that product doesn't cover the missing pieces; 409 `unavailable` for a product not baked
today; 409 `not_editable` for PUT on a voided sale; 404 for ids that aren't store sales.

## Limits

One daily limit per product and day covers web + phone + store. «Prodat N ks nad limit» sends the extra pieces in
`overLimit`; the server raises that day's limit by exactly the missing pieces (`product_day_limits`, audit
`product.day_limit` with note «Limit zvýšen prodejem na prodejně, +N ks»), so `used ≤ limit` stays true and the web
keeps showing the product as sold out. The raise is stored in `reservations.limit_raised` and taken back on void
(for today and later days) and before an edit is re-checked. Writers lock the product rows in ascending id order.

## Elsewhere

- `GET /admin/reservations`: store rows have `channel: store`, `displayStatus: sold`, `customer.id: null`,
  `createdBy`, `large: false`; new `counts.sold`, `sources {web, phone, store}` and `status=sold`
  (`status=picked_up` no longer includes store sales). Reservation steps and PATCH answer 409 `store_sale`.
- `GET /admin/production`: store sales are not in `reserved`; rows add `web`, `phone`, `storeSold`, `storeHistory`
  (sold per day of `storeDays`), `limit`, `limitFree`; `estimateSource` adds `sales` (average of real store sales on
  the last 4 same weekdays that had any sale; a day's manual estimate still wins; no sales → old average).
- Workshop order list, Velké objednávky and the closed-day reservation count leave store sales out.
