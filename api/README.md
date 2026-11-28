# API

Slim 4 app. Entry `public/index.php`, wiring in `src/Services.php` + `src/AppFactory.php`.

- New admin route: add it under `/api/v1/admin/...` in `AppFactory` with
  `->add(new RequirePermission(Permissions::X))->add($staffOnly)`.
- Writes that need an e-mail: `Outbox::enqueue()` inside the same `Database::transaction()`.
- Staff changes: `AuditLog::record()` inside the same transaction.
- Tests: `tests/Integration/DatabaseTestCase.php` gives a clean `bakery_test` DB, a frozen clock, a fake mailer
  and `request()` with a cookie jar + CSRF header.

Commands: `composer test`, `composer stan`, `composer lint`, `composer fix`, `vendor/bin/phinx migrate|seed:run`.
