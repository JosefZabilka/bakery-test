# Phase 2 API: website catalogue (Domů, Co pečeme, product detail, search)

All paths under `/api/v1`. Rules, errors and auth as in [`phase1-api.md`](phase1-api.md). Dates are
`YYYY-MM-DD` (Europe/Prague); an invalid `date` → 422 `validation_failed` (`fields.date`). Without `date` the
day is the first bookable, not sold-out day (same as `/public/products`). Product cards everywhere have the
`/public/products` shape plus `featured`.

## Public (website)

| Method | Path | Notes |
|---|---|---|
| GET | `/public/home` | `shop`, `status` {open, closesAt `HH:MM`\|null, nextOpen {date, weekday, time}\|null} (opening hours + closed days, Prague time), `categories[]`, `inStoreAlso[]` (setting `home_in_store_also`, JSON list), `date`, `bookable`, `featured[]` (up to 8 products marked "Na Domů"; none marked → the first offered) |
| GET | `/public/categories` | `categories[]` {id, slug, name, title, lead, facts[], tips[], photo, productCount (visible products)}, in the admin's order; only categories that are not archived/deleted and have ≥ 1 visible product |
| GET | `/public/categories/{slug}?date=` | `category`, `date`, `bookable`, `products[]` (cards + `nextAvailable`: first coming bookable day that still has it, for "Znovu v so 28. 11."; null when available), `empty` (W-M52: nothing of the category can be reserved on any coming day), `others[]` (the other categories, "Další, co pečeme"), `offerCount` ("Celá nabídka (N druhů)"). 404 `not_found` |
| GET | `/public/products/{slug}?date=` | `product` (card + `allergens` [{code, name}] or null = not filled in, `photos[]`), `category` (breadcrumb), `requestedDate`, `selectedDate`, `movedToNextFreeDay` (asked day sold out / not baked → first coming day that has it, W-M19), `days[]` {date, weekday, bookable, availability `available\|last\|sold_out\|not_baked\|unavailable`, remaining} for the day tabs, `related[]` (up to 4, same category first). Hidden or deleted → 404 `not_found` |
| GET | `/public/search?q=&date=` | Case- and diacritics-insensitive (`utf8mb4_0900_ai_ci`: "vanocka" finds "Vánočka"); every word (max 5) must match the name, category or description; name prefix first, then name contains, then menu order. `q` is trimmed, max 60 chars; under 2 chars → `tooShort: true`, no results. → `q`, `date`, `bookable`, `tooShort`, `results[]` (max 20 cards), `total`, `alternatives[]` (4 favourites when nothing was found; the phone comes from `/public/settings`). Recent searches stay in the browser. |

## Admin (staff session)

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/admin/categories` | `products.manage` or `web.manage` | `categories[]`: public shape + `sort`, `productTotal` (products not deleted, incl. hidden), `archivedAt`, `onWeb`; active ones in order, archived after, deleted never |
| POST | `/admin/categories` | `products.manage` | `{name, slug?}` → 201 `category` at the end of the order. See «Category management» |
| PATCH | `/admin/categories/{id}` | `products.manage` | `{name?, slug?}` → `category`. Audit `category.rename` |
| PUT | `/admin/categories/order` | `products.manage` | `{ids: [...]}` = every active category once → `categories[]`; other set → 409 `stale_order`. Audit `category.reorder` |
| POST | `/admin/categories/{id}/archive` · `/restore` | `products.manage` | → `category`; idempotent; restore puts it at the end. Audit `category.archive` / `category.restore` |
| DELETE | `/admin/categories/{id}` | `products.manage` | body optional `{products: 'move', moveTo}` or `{products: 'delete'}` → `{deleted, products, movedTo}`; with products and no choice 409 `category_not_empty` (`productCount`). Audit `category.delete` |
| GET | `/admin/categories/{id}` | `web.manage` | `category` |
| PUT | `/admin/categories/{id}` | `web.manage` | `{name?, title?, lead?, facts?, tips?, photoAlt?}`; missing keys stay. photoAlt ≤ 200 (null clears). name 2–64, title ≤ 120, lead ≤ 400 (null clears), facts ≤ 5 rows of 1–120, tips ≤ 5 rows of 1–160 → `category`; 422 `fields` per key. Audit `category.update` |
| POST | `/admin/categories/{id}/photo` | `web.manage` | multipart `photo` (+ `crop`), same rules and AVIF/WebP/JPEG 600/1200 variants as product photos → `category`. Audit `category.photo` |
| PATCH/POST | `/admin/products…` | `products.manage` | now also `featured` (bool, Domů "Rezervace na zítřek"), `allergens` (list of EU numbers 1–14, `[]` = none, null = not filled in) and `photoAlt` (≤ 200, the photo's alt text; '' / null clears) |

`web.manage` is the owner's (Majitel) only; Vedoucí prodejny gets 403.

## Data

- Migration `20261128000002`: `product_categories` + `title`, `lead`, `facts_json`, `tips_json`, `photo_path`,
  `photo_variants`, `updated_at`; `products` + `allergens` (JSON), `featured`. `description` and `sort`
  (= the plan's `sort_order`) exist since phase 0. `lead` is a reserved word in MySQL 8: quote it in raw SQL.
- Seeder `A6WebsiteMenuSeeder` (runs after A4, also on an existing DB: `vendor/bin/phinx seed:run -s A6WebsiteMenuSeeder`):
  category texts and photos, 17 products (Chléb 6, Pečivo 4, Sladké 4, Vánočka 3), descriptions, allergens,
  4 favourites, `home_in_store_also`. It only fills empty fields and missing slugs, so admin edits survive.

## Photos and alt texts (task #1120)

- Photo object: `{src, thumb, width, height, sources{avif, webp, jpg}, alt}`. `src` = largest JPEG, `thumb`
  = smallest JPEG (160 px for seeded photos, 600 for uploads) for cart, search, profile and gallery
  thumbnails, `height` follows `variants.ratio` (uploads 4:3, seeded products 4:5), `alt` = the owner's
  description ('' = none or decorative). Old single-JPEG stand-ins keep `width`/`height` null.
- Product detail `photos[]` = main photo + `products.gallery` ([{path, variants, alt}]).
- Categories also have `tilePhoto` (4:5, Domů and «Další kategorie» tiles); null = tiles use `photo`, also as
  soon as the category photo is an upload, so a demo tile never sits next to the bakery's own photo.
- Migration `20261130000001`: `products.photo_alt`, `products.gallery`, `product_categories.photo_alt`,
  `tile_photo_path`, `tile_photo_variants`.
- Seeder `B1DemoPhotosSeeder` (after A6, also on upgrades): copies `db/seeds/mock-photos/v2` to
  `MEDIA_DIR/mock/v2` and replaces only seeded stand-ins (`photo_path` `mock/…`) with the demo photos and
  their alt texts; uploads and admin-edited alts stay. Products without a fitting photo yet (Rohlík tukový,
  Tvarohový koláč, Vánočka bez rozinek, Mini vánočka, Makový koláč) show the text tile.

## Category management (task #1193)
- Name: trimmed, inner spaces collapsed, 2–64 characters, unique case-insensitively among active AND
  archived categories. A clash answers 422 `fields.name` + `conflict {id, name, archived}` (the admin offers
  «Obnovit» for an archived one). Web address `slug`: `[a-z0-9]+(-[a-z0-9]+)*`, ≤ 32, unique; left out on
  create = made from the name (no diacritics, `-2`, `-3` … when taken). Changing it breaks old links.
- Archived: hidden on the website with all its products (lists, category page and product detail 404, search,
  offer, reservations and edits refuse them as `unavailable`: `ProductService::ON_WEB`, `Stock`). Reservations
  that already have the products keep them. The admin still lists and edits the products.
- A category shows on the website only with ≥ 1 visible product, so a new one appears with its first product.
  Prerendered pages are built at deploy time; a new category page is served by `spa.html` until the next build.
- Delete is final. Products inside (not deleted) block it unless the request moves them (all products of the
  category, deleted ones too, so they stay restorable) to another ACTIVE category or deletes them (like
  Produkty › Smazat). One transaction; every category write locks all category rows first. The row stays
  with `deleted_at` and slug `~<id>` (FK of deleted products, statistics); its name and address are free again.
  Restoring a product of a deleted category answers 409 `category_deleted`.
- Migration `20261130000003`: `product_categories.archived_at`, `deleted_at` (nullable datetimes, MySQL 5.6+ /
  MariaDB 10.3+).
