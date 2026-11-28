# Phase 2 API: website catalogue (Domů, Co pečeme, product detail, search)

All paths under `/api/v1`. Rules, errors and auth as in [`phase1-api.md`](phase1-api.md). Dates are
`YYYY-MM-DD` (Europe/Prague); an invalid `date` → 422 `validation_failed` (`fields.date`). Without `date` the
day is the first bookable, not sold-out day (same as `/public/products`). Product cards everywhere have the
`/public/products` shape plus `featured`.

## Public (website)

| Method | Path | Notes |
|---|---|---|
| GET | `/public/home` | `shop`, `status` {open, closesAt `HH:MM`\|null, nextOpen {date, weekday, time}\|null} (opening hours + closed days, Prague time), `categories[]`, `inStoreAlso[]` (setting `home_in_store_also`, JSON list), `date`, `bookable`, `featured[]` (up to 8 products marked "Na Domů"; none marked → the first offered) |
| GET | `/public/categories` | `categories[]` {id, slug, name, title, lead, facts[], tips[], photo, productCount (visible products)} |
| GET | `/public/categories/{slug}?date=` | `category`, `date`, `bookable`, `products[]` (cards + `nextAvailable`: first coming bookable day that still has it, for "Znovu v so 28. 11."; null when available), `empty` (W-M52: nothing of the category can be reserved on any coming day), `others[]` (the other categories, "Další, co pečeme"), `offerCount` ("Celá nabídka (N druhů)"). 404 `not_found` |
| GET | `/public/products/{slug}?date=` | `product` (card + `allergens` [{code, name}] or null = not filled in, `photos[]`), `category` (breadcrumb), `requestedDate`, `selectedDate`, `movedToNextFreeDay` (asked day sold out / not baked → first coming day that has it, W-M19), `days[]` {date, weekday, bookable, availability `available\|last\|sold_out\|not_baked\|unavailable`, remaining} for the day tabs, `related[]` (up to 4, same category first). Hidden or deleted → 404 `not_found` |
| GET | `/public/search?q=&date=` | Case- and diacritics-insensitive (`utf8mb4_0900_ai_ci`: "vanocka" finds "Vánočka"); every word (max 5) must match the name, category or description; name prefix first, then name contains, then menu order. `q` is trimmed, max 60 chars; under 2 chars → `tooShort: true`, no results. → `q`, `date`, `bookable`, `tooShort`, `results[]` (max 20 cards), `total`, `alternatives[]` (4 favourites when nothing was found; the phone comes from `/public/settings`). Recent searches stay in the browser. |

## Admin (staff session)

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/admin/categories` | `web.manage` | `categories[]` (public shape) |
| GET | `/admin/categories/{id}` | `web.manage` | `category` |
| PUT | `/admin/categories/{id}` | `web.manage` | `{name?, title?, lead?, facts?, tips?}`; missing keys stay. name 2–64, title ≤ 120, lead ≤ 400 (null clears), facts ≤ 5 rows of 1–120, tips ≤ 5 rows of 1–160 → `category`; 422 `fields` per key. Audit `category.update` |
| POST | `/admin/categories/{id}/photo` | `web.manage` | multipart `photo` (+ `crop`), same rules and AVIF/WebP/JPEG 600/1200 variants as product photos → `category`. Audit `category.photo` |
| PATCH/POST | `/admin/products…` | `products.manage` | now also `featured` (bool, Domů "Rezervace na zítřek") and `allergens` (list of EU numbers 1–14, `[]` = none, null = not filled in) |

`web.manage` is the owner's (Majitel) only; Vedoucí prodejny gets 403.

## Data

- Migration `20261128000002`: `product_categories` + `title`, `lead`, `facts_json`, `tips_json`, `photo_path`,
  `photo_variants`, `updated_at`; `products` + `allergens` (JSON), `featured`. `description` and `sort`
  (= the plan's `sort_order`) exist since phase 0. `lead` is a reserved word in MySQL 8: quote it in raw SQL.
- Seeder `A6WebsiteMenuSeeder` (runs after A4, also on an existing DB: `vendor/bin/phinx seed:run -s A6WebsiteMenuSeeder`):
  category texts and photos, 17 products (Chléb 6, Pečivo 4, Sladké 4, Vánočka 3), descriptions, allergens,
  4 favourites, `home_in_store_also`. It only fills empty fields and missing slugs, so admin edits survive.
