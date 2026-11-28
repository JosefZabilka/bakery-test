# Phase 3 API: customer accounts and profile

All paths under `/api/v1`. Errors, CSRF and the reservation rules as in [`phase1-api.md`](phase1-api.md): every
POST/PATCH needs the `bakery_csrf` cookie echoed in `X-CSRF-Token` and an allowed `Origin`. Errors are
`{error: {code, message, fields?}}`; Czech `message`s are meant to be shown. Times are ISO 8601 with the Prague
offset. Codes/SMS: none anywhere. The e-mails (E01, E06, E08 and the links in E02/E07/E07b) are described in the
README, "Phase 3 e-mails".

## Session

- Cookie `bakery_customer` (HttpOnly, SameSite=Lax, `Secure` when `COOKIE_SECURE`), `Max-Age` 30 days: one
  session per device, 30 days from the login ("30 dní na zařízení"). The DB keeps only the sha256 of the token
  (`customer_sessions`).
- Independent of the staff session (`bakery_staff`): a staff login is no customer login and vice versa.
- CSRF: the shared double-submit token, not bound to the customer session (web and admin share the cookie;
  rotating it on a customer login would break an open admin in the same browser).
- A blocked or closed account (`customer_accounts.blocked_at` / `closed_at`, set by phase 4) has no valid
  session: the next request answers 401, so blocking signs the customer out at once.

## Auth (`/auth/…`)

| Method | Path | Body | Answer |
|---|---|---|---|
| GET | `/auth/session` | – | 200 `{customer}` or `{customer: null}` (no session, expired, blocked or closed), `Cache-Control: no-store`. The website's session check on every page (web #1031): no 401 in the console for signed-out visitors. |
| POST | `/auth/register` | `{name, email, password, phone?}` | 201 + cookie, `{customer, expiresAt}`. Signed in at once (Q4: verification only marks the e-mail). E01 with a 24 h link to `WEB_URL/ucet/overeni-emailu#token=…`. 422 `fields` name/email/phone/password (same rules as checkout; password ≥ 8 chars with a letter and a digit). 409 `email_taken` (also `fields.email`). 429 after 10 sign-ups an hour from one IP. The account takes over the `customers` row the shop already knows by this e-mail (Q11). Audit `customer.register`. |
| POST | `/auth/login` | `{email, password}` | 200 + cookie, `{customer, expiresAt}`; sets `last_login_at`. 401 `invalid_credentials` (same message for wrong password, unknown e-mail, blocked or closed account) with `attemptsLeft`. **Lockout**: 5 failures for one e-mail within 10 min lock it for **15 min** from the 5th → 429 `login_locked` {retryAfter, lockedUntil}, `Retry-After`; retrying while locked doesn't extend it, a success resets the count. 30 failures from one IP in 10 min → 429 `too_many_attempts`. Shares `login_attempts` with staff (scope `customer`). |
| POST | `/auth/logout` | – | 204, cookie cleared, this device's session deleted. 401 without a session. |
| POST | `/auth/verify-email` | `{token}` | 200 `{verified: true, alreadyVerified}`. Single use; clicking a used link of a verified e-mail answers `alreadyVerified: true`. 410 `verify_link_expired` after 24 h, 404 `verify_link_invalid`. No login needed. |
| POST | `/auth/resend-verification` | `{email}` without a session; nothing with one | 202 `{ok, resendAfter: 60}` always. Sends a new E01 only to an active, unverified account, at most one per 60 s and 5 an hour; 429 after 10 calls / 10 min from one IP. |
| POST | `/auth/forgot-password` | `{email}` | 202 `{ok, resendAfter: 60}` always ("odkaz odeslán"); 422 for an empty/invalid e-mail. E06 with a 60 min single-use link to `WEB_URL/ucet/nove-heslo#token=…` only for an active account; the newest link invalidates older ones; one per 60 s, 5 an hour; 429 after 10 calls / 10 min from one IP. Audit `customer.password_reset_requested`. |
| POST | `/auth/reset-password` | `{token, password}` | 200 + cookie `{customer, expiresAt}`: new password, **every other device signed out**, this one signed in, e-mail marked verified (the link proved it). 410 `reset_link_invalid` (expired, used, older link, blocked/closed account), 422 `fields.password`. Audit `customer.password_reset`. |

`customer` (also `GET /me`): `{id, name, email, phone, emailVerified, address: {street, city, postcode "110 00", note} | null, createdAt, lastLoginAt}`.

## Profile (`/me…`, customer session required, else 401 `unauthenticated`)

| Method | Path | Notes |
|---|---|---|
| GET | `/me` | `{customer}` (checkout prefill: name, e-mail, phone). |
| PATCH | `/me` | `{name?, phone?, address?}`; missing keys stay, `phone: ""`/`null` and `address: null` remove them. Address: street 3–160, city 2–80, postcode 5 digits ("110 00" ok), note ≤ 300; one address per account (`customer_addresses`, used by delivery in phase 6). The login e-mail is not editable. 422 `fields` (`name`, `phone`, `address.street`, …). Audit `customer.profile_update` without personal data. |
| GET | `/me/reservations?scope=upcoming\|past&page=&perPage=` | Own reservations = made under the account's customer **or** with the account's e-mail (Q11: phone orders in the shop show up too). `upcoming`: pickup today or later, any status, soonest first, max 50, `paging: null`. `past`: earlier days, newest first, `perPage` 1–50 (default 10), `paging {page, perPage, total, hasMore}`. Items: the guest-page view (`number, status, pickupDate, window, items[], pieces, totalCzk, note, cancelUntil, cancelState, cancelSource, token, orderUrl, cancelUrl, icsUrl, …`) plus `channel` (web/phone), `editState` (= `cancelState`: `allowed` only before the self-cancel deadline) and `editUntil`. The answer also carries `photos` {productId: src} for the order cards (products that still have a photo, one query per list). 422 for another `scope`. |
| GET | `/me/reservations/{number}` | `{reservation}`; someone else's or unknown number → 404 `not_found`. |
| PATCH | `/me/reservations/{number}` | Q7 "Upravit": `{date?, windowId?, items?, note?}` until the self-cancel deadline (`cancel_until`). Same rules as checkout under the same row locks: stock (409 `stock_changed` with `cart`, `windows`), a full window only blocks a **move** into it (409 `window_full`), a new day must be bookable (order cutoff, closed days). Items already in the order keep their price and stay editable even if hidden on the web since (phone orders); new products must be on the web offer. If the edited order's own deadline has passed (e.g. it becomes a large order, deadline 2 days before) → 409 `edit_deadline_passed`. After the deadline → 409 `edit_deadline_passed` (with `reservation`); picked up/cancelled → 409 `not_editable`. 200 `{reservation, changed}`; a real change writes history (`edit`, actor `customer`), audit `reservation.update_by_customer` and E07 (only when day, window or items changed); `changed: false` when nothing changed. Status stays. |
| POST | `/me/reservations/{number}/validate` | Cart check while editing (web #1031): `{date, items, windowId?}` → the `/public/cart/validate` answer plus `windows`, `allFull`, `nextFreeDay` for that day, but the order's **own pieces and window place count as free** and its own items stay allowed when hidden on the web since (the same view the PATCH judges by). Nothing is saved. 404 for others' orders, 409 `not_editable` when picked up/cancelled. |
| POST | `/me/reservations/{number}/cancel` | Session-authorised wrapper over phase 1's `ReservationCancelService` (same rules, codes and E07b as the signed link): until 18:00 the day before (large orders earlier), sets `cancel_source = customer`, frees stock and window place, history actor `customer`, audit `reservation.cancel_by_customer`. 200 `{reservation, alreadyCancelled}` (repeating it answers `alreadyCancelled: true`, no second e-mail). 409 `deadline_passed` / `picked_up` / `already_cancelled` (with `reservation`), 404 for others' orders, 429 after 10 tries / 10 min. |
| POST | `/me/reservations/{number}/reorder` | "Objednat znovu": `{date?}` (default: the first bookable, not sold-out day). Returns the `/public/cart/validate` answer for the order's items on that day (`date, bookable, cart {lines[] with issue unavailable/not_baked/sold_out/reduced, items[] = what fits, pieces, totalCzk, changed}, large, cancelUntil, selfCancelEnabled`) plus `fromNumber`. Nothing is saved; the web puts `cart.items` into the cart. Products gone from the offer keep their name from the order. |
| GET | `/me/favourites?limit=` | Oblíbené: the most ordered products (pieces in the customer's non-cancelled orders) still on the web offer, as product cards for the first bookable day; `limit` 1–8, default 2. `{date, products[]}`; `[]` for a new customer. |

## Changes to phase 1 endpoints

- `POST /public/reservations`: with a customer session the reservation is filed under the account's customer
  (shows in the profile even when another e-mail was typed in; E02 and the signed link still go to the typed
  e-mail). An e-mail that belongs to a **blocked or closed** account → 403 `account_blocked` ("Rezervaci přes web
  teď nemůžeme přijmout. Zavolejte nám prosím na …"), also for guests (any letter case). Phone orders by staff
  are not refused.
- Guest signed link `/o/{number}?t=` (`GET/POST /public/reservations/{number}…`) is unchanged from phase 1; E02/E07
  already carry "Zobrazit rezervaci" / "Zrušit rezervaci". Profile reservations include the same `orderUrl`.

## Data (migration `20261128000003_create_customer_account_tables`)

- `customer_accounts`: customer_id (unique → customers), email (unique, lower case), password_hash (Argon2id;
  NULL after anonymisation), email_verified_at, last_login_at, blocked_at, blocked_by (→ staff_users),
  closed_at, created_at, updated_at; index (blocked_at, closed_at) for phase 4's state tabs.
- `customer_sessions` (account_id, token_hash unique, ip, user_agent, created/last_seen/expires_at).
- `email_verifications` (account_id, email the link verifies, token_hash unique, created_at, expires_at, used_at).
- `customer_addresses` (account_id, street, city, postcode 5 digits, note, is_default).
- `password_resets` purpose `customer` uses `subject_id = customer_accounts.id`.
- `reservations`: index (customer_email, pickup_date) for the profile lists (OR with the customer_id index).
- `login_attempts` scope `customer` (table from phase 0).

## Defaults taken

- Q4: active at once; unverified accounts can do everything (banner + resend in the UI).
- Q6: guests keep the phase 1 signed link (read + Zrušit); "Vytvořit účet" on that page links to sign-up.
- Q7: "Upravit" = PATCH above until the self-cancel deadline; the web re-opens the cart with the order.
- Q11: profile = account's customer + same e-mail; no manual linking UI yet (phase 4 Zákazníci).
- Customer lockout 15 min (WA copy), staff stays 10 min. Customer reset link 60 min, staff 30 min.
