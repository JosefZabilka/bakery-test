# API

Slim 4 app. Entry `public/index.php`, wiring in `src/Services.php` + `src/AppFactory.php`.

- New admin route: add it to the `/admin` group in `AppFactory` (the group requires the staff session) with
  `->add($can(P::X))` for its permission.
- Writes that need an e-mail: `Outbox::enqueue()` inside the same `Database::transaction()`.
- Staff changes: `AuditLog::record()` inside the same transaction.
- Tests: `tests/Integration/DatabaseTestCase.php` gives a clean `bakery_test` DB, a frozen clock, a fake mailer
  and `request()` with a cookie jar + CSRF header; `ShopTestCase` adds a small shop (products, windows, rules).
- Stock/window checks: `Reservations\StockGuard::check(..., lock: true)` inside `Database::retryingTransaction()`;
  lock order is always reservation row → product rows → window rows.
- Phase 1 endpoints and rules: `docs/phase1-api.md`; phase 2: `docs/phase2-api.md`; phase 3 (customer accounts):
  `docs/phase3-api.md`; settings, site keys, CORS: `docs/settings-api.md`. Customer tests extend `CustomerTestCase` (sign-up, login, mailed tokens).

Commands: `composer test`, `composer stan`, `composer lint`, `composer fix`, `vendor/bin/phinx migrate|seed:run`.
