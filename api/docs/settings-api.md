# Settings API (goal #32, «Nastavení»)

DB-backed settings for an installable bakery: one registry, admin read/write per group, publishable
site keys and «Povolené domény» (CORS) for websites on other domains. Spec: den outputs t984/impact.md §2–3,
t985/settings-spec.md. Admin screens come with #1057, hardcoding removal with #1058.

## Storage
- Table `settings` (`key`, `value`, `updated_at`), unchanged since phase 0.
- `src/Settings/SettingsSchema.php` = the registry: every Nastavení key with type, group, visibility
  (`public` → `GET /public/settings`, `admin`, `secret` = write-only) and a **neutral** product default.
  `Settings::get($key)` falls back to that default when the row is missing.
- Bakery values (today Pekárna U Lípy) come from `db/seeds/A2SettingsSeeder.php` (`INSERT IGNORE`: admin
  edits survive a re-seed). Splitting base/demo seeders is the installer's job (#987).
- Phase 0 keys stay readable: `address` → `address_street`, `sender_email/name` → `mail_from_email/name`
  (migration 20261128000006 copies them; `SettingsSchema::LEGACY` reads the old key until the new one exists).
- Secrets (`smtp_password`) are encrypted with `APP_KEY` from `.env` (sodium secretbox, `v1:` prefix).
  Without `APP_KEY` saving a secret answers 409 `app_key_missing`. Generate one:
  `php -r 'echo "base64:", base64_encode(random_bytes(32)), PHP_EOL;'`.
- `settings_version` goes +1 on every save that changes something (also in the public `brand.version`).

## Groups and keys
| Group (route) | Permission | Keys |
|---|---|---|
| `bakery` (Pekárna) | `web.manage` (owner) | shop_name*, shop_name_genitive, shop_name_locative, about_short (≤200), address_street, address_city, address_zip (→ "616 00"), phone (CZ → "+420 601 234 567"), contact_email, legal_operator, legal_ico (8 digits + checksum), legal_dic (CZ + 8–10 digits), legal_address, payment_note (≤120), cancel_terms_text (≤1000) |
| `appearance` (Vzhled) | `web.manage` | brand_accent (#RRGGBB, white text contrast ≥ 4.5 : 1), logo + storefront_photo (media, set only by the upload endpoints below), storefront_alt |
| `email` (Odesílání) | `settings.manage` (owner, vedoucí) | mail_transport (smtp/mail, default smtp; switching to smtp needs smtp_host), smtp_host, smtp_port (1–65535), smtp_encryption (ssl/starttls/none), smtp_user, smtp_password (secret), mail_from_name, mail_from_email (required once e-mail can go out: smtp_host set or mail_transport mail) |
| `web` (Propojení s webem) | `web.manage` | web_mode (shipped/same_domain/other_domain), web_url (https, path allowed, required unless shipped), admin_url, order_page_mode (customer_site/hosted), allowed_origins (list of `https://host[:port]`, max 20, no duplicates; `http` only for localhost/127.0.0.1/*.test) |

## Endpoints
All under `/api/v1`, staff session + CSRF like every admin route.
- `GET /admin/settings` (settings.manage) → `{groups: {<group>: {values, savedAt}}}`, only the groups the user may see.
- `GET /admin/settings/{group}` → `{values: {key: value}, savedAt}`. Secret: `{set, readable}` (`readable` false =
  stored with another APP_KEY). Media: `{path, url, bytes, uploadedAt}` or null (bytes/uploadedAt null when the file is missing). Ints as numbers, origins as an array.
- `PUT /admin/settings/{group}` `{values: {key: value}}` → same shape. Partial: keys not sent stay. Errors: 422
  `validation_failed` with `fields` (Czech messages; unknown key / other group's key = "Neznámé nastavení.").
  Nothing is saved when any field fails. Secret `""` = unchanged, `null` = removed. Audited as `settings.save`
  (only changed keys; secrets as `••••`).
- `POST /admin/settings/email/test` `{to?}` (settings.manage) → `{sent, to, mode}`; sends now through the current
  way (not the outbox), `mode` as in `sending.mode`. 409 `sending_not_set_up` when nothing can send (no SMTP and no
  `mail()`/sendmail); 502 `smtp_failed` / `mail_failed` with `error.detail` = raw PHPMailer/PHP error for the code
  box (also written to the PHP error log and the audit log with `mode`).
- `POST /admin/settings/appearance/{logo|storefront_photo}` (web.manage), multipart `file` → same shape as
  `GET /admin/settings/appearance`. Logo: SVG or PNG, ≤ 2 MB; PNG ≥ 512 px wide, re-encoded with GD (metadata
  dropped), scaled to ≤ 1024 px; SVG is refused (422 `fields.logo`) when it has a DOCTYPE/entities, scripts,
  `on*` handlers, foreignObject/iframe/embed/object/animate/set, or `href`/`url()` pointing outside the file
  (only `#id` and `data:image/…;base64` allowed). Stored under `media/brand/`. Storefront photo: the product
  photo pipeline (JPG/PNG ≥ 1200 × 900, 4:3, AVIF/WebP/JPEG at 600/1200 px); the key holds the 1200 px JPEG.
  The replaced files are deleted; audited as `settings.save`; `settings_version` +1.
- `DELETE /admin/settings/appearance/{logo|storefront_photo}` → removes the file and empties the key.
- `GET /admin/site-keys` (web.manage) → `{keys: [{id, name, kind, masked, createdAt, createdBy, lastUsedAt, lastOrigin, active, revokedAt}]}`.
- `POST /admin/site-keys` `{name, kind: live|test}` → 201 `{key, secret}`; `secret` (`pk_live_<32 hex>`) is shown
  only here, the DB keeps its sha256. Max 10 active keys (409 `too_many_keys`).
- `POST /admin/site-keys/{id}/revoke` → `{key}`; final, idempotent.
- `GET /admin/web-connection` → `{status: {mode, state, lastRequestAt, lastOrigin, today: {accepted, rejected, reservations}, origins: […]}}`;
  state = `not_needed` (shipped, no keys) · `not_set_up` (no active key or no domain) · `waiting` · `connected`.
- `POST /admin/web-connection/check` `{url}` → `{check: {ok, origin, allowed, lastKeyAt}}`: ok = the page's origin
  is allowed and sent a call with a valid key in the last 24 h.
- `GET /public/settings` gains `brand`: name, aboutShort, address {street, city, zip}, phone, contactEmail,
  legal {operator, ico, dic, address}, paymentNote, cancelTerms, accent, logo, storefrontPhoto, storefrontAlt,
  webUrl, version. Admin/secret keys are never in it. The phase 1 `shop` block is unchanged.

## Origins, CORS and site keys (`OriginPolicy`, `WebAccessMiddleware`, `CsrfMiddleware`)
- **First party**: `.env ALLOWED_ORIGINS` (dev ports; checked without touching the DB) + the origins of the
  settings `web_url` and `admin_url`. Everything works as before (double-submit CSRF cookie).
- **Partner** (`allowed_origins`): CORS (`Access-Control-Allow-Origin` = the origin, credentials, `Vary: Origin`,
  preflight 204 with `X-Site-Key`, `X-CSRF-Token`, `Idempotency-Key`, `Content-Type`) on `/public/*`, `/auth/*`,
  `/me*` and `/csrf` only. `/admin` is never cross-origin (403 `origin_denied` on writes, no CORS headers).
  - A write to `/public/*` with a valid `X-Site-Key` needs no CSRF cookie pair (the browser doesn't send the
    API's cookies cross-site; the Origin check stays).
  - Without a key the cookie pair is needed: works for a same-site subdomain (`GET /csrf` returns the token in
    the body, `credentials: 'include'`).
- **Denied**: writes 403 `origin_denied`; reads are served but without CORS headers (the browser hides them).
- An unknown or revoked `X-Site-Key` → 401 `site_key_invalid` on any method (with CORS headers, so the page can
  read it).
- Every call from a partner/denied origin (or with a key) adds to `web_traffic` (day, origin, accepted, rejected,
  reservations, last_key_at) and updates the key's `last_used_at/last_origin`.

## Mail server
`Mail\MailServer::resolve()` → `transport` smtp | mail | sendmail | none:
1. `.env MAIL_*` while `MAIL_HOST` is set there (dev Mailpit, tests) → smtp;
2. the `email` group's SMTP when `mail_transport` = smtp and `smtp_host` is filled in (password decrypted per send,
   read fresh so the mail worker sees admin changes) → smtp;
3. otherwise `Mail\LocalMail`: PHP `mail()` (PHPMailer `isMail()`), or `isSendmail()` with php.ini
   `sendmail_path` / `/usr/sbin/sendmail` when `mail()` is in `disable_functions`, or none. `.env MAIL_LOCAL_METHOD`
   = mail | sendmail | off forces it (tests, odd hosts).
Sender fallback: `MAIL_FROM` → `mail_from_email` → `sender_email` → `contact_email`; name likewise down to
`shop_name`. `setFrom()` also sets the envelope sender (`-f` for mail()), so SPF checks the From domain; the
installer sets `mail_from_email` = `objednavky@<web domain>` (unless a real one exists). A failed mail()/sendmail
throws «Funkce mail() hostingu e-mail nepřijala: <PHPMailer error> <PHP warning>»: the worker keeps the e-mail
pending with backoff, writes `email_log` (Zprávy) and the PHP error log; nothing is dropped.
`EmailTemplates::sendingMode()` = `MailServer::mode()`.

## E-mails and ICS (#1081)
- No bakery literals in api/: every e-mail renders `Settings::emailShop()` = `shop()` (shop_name, address_street,
  phone, web_url, registry defaults when unset) + `accent` (= `brand_accent`, used for the button incl. the Outlook
  VML, wordmark and links; anything but `#RRGGBB` falls back to the registry default).
- Empty address/phone/web are left out of the header link, footer and plain-text signature (fresh install).
- `shopNameForms()`: `shop_name_genitive/locative`, else the plain `shop_name` (no automatic declension).
- ICS: `PRODID:-//<shop_name without diacritics>//Rezervace//CS`, UID host = web_url host, else `localhost`.
- U Lípy output is unchanged because A2SettingsSeeder stores its values (byte-identical render, see
  tests/Integration/EmailBrandingTest.php for another bakery and a fresh install).

## Not in this step
- A PNG rendering of SVG logos for e-mails and the generated favicons (needs a rasteriser; GD can't read SVG).
  The e-mail logo is still web/public/email/logo.png; once an uploaded PNG `logo` exists the layout should use it.
- Using the new keys in web/ and legal pages (`about_short`, `contact_email`, `cancel_terms_text`,
  `order_page_mode`…).
- Test keys (`kind: test`) are stored and shown but don't yet mark reservations as demo / skip e-mails.
- iframe `frame-ancestors` from allowed_origins belongs to the web server of web/, not the API.
