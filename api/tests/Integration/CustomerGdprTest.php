<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Support\Database;

/** GDPR tools of Zákazníci (K10–K14), checked table by table. */
final class CustomerGdprTest extends AdminPhase4TestCase
{
    private const NAME = 'Jana Nováková';
    private const PHONE_DIGITS = '601234567';

    private int $customerId;
    private int $accountId;
    /** @var list<int> */
    private array $reservationIds = [];

    /** A customer with everything phase 1–3 stores about a person. */
    private function richCustomer(): void
    {
        $this->registered();                       // account, session, E01 + verification token
        $this->customerId = (int) Database::run($this->pdo, 'SELECT customer_id FROM customer_accounts WHERE email = ?', [self::EMAIL])->fetchColumn();
        $this->accountId = (int) Database::run($this->pdo, 'SELECT id FROM customer_accounts WHERE email = ?', [self::EMAIL])->fetchColumn();
        Database::run($this->pdo, "INSERT INTO customer_addresses (account_id, street, city, postcode, note, is_default, created_at) VALUES (?, 'Lipová 99', 'Praha', '11000', 'zvonit 2x', 1, UTC_TIMESTAMP())", [$this->accountId]);
        $first = $this->submit(['note' => 'Prosím nakrájet, volejte ' . self::PHONE_DIGITS], 'idem-key-1');   // E02 + stored idempotent reply
        self::assertSame(201, $first->getStatusCode(), (string) $first->getBody());
        $second = $this->reserve(['items' => [['productId' => $this->vanocka, 'qty' => 2]]]);
        $this->request('POST', '/api/v1/me/reservations/' . $second['number'] . '/cancel');
        $ids = array_values(array_map('intval', Database::run($this->pdo, 'SELECT id FROM reservations WHERE customer_id = ? ORDER BY id', [$this->customerId])->fetchAll(\PDO::FETCH_COLUMN)));
        $this->reservationIds = $ids;
        Database::run($this->pdo, 'UPDATE reservations SET cancel_reason = ? WHERE id = ?', ['Nestihnu to, Jana Nováková', $ids[1]]);
        $this->request('POST', '/api/v1/auth/forgot-password', ['email' => self::EMAIL]); // password_resets + E06
        $this->newBrowser();
        $this->customerLogin(self::EMAIL, 'spatne-heslo-1');                          // login_attempts

        $this->loginOwner();
        // Staff edit writes the order (with contact data) into the audit log.
        $this->send('PATCH', '/api/v1/admin/reservations/' . $ids[0], ['note' => 'Zabalit zvlášť pro paní Novákovou'], 200);
        $this->send('PATCH', "/api/v1/admin/customers/{$this->customerId}", ['staff_note' => 'Paní Nováková chodí v pátek'], 200);
        $job = $this->send('POST', "/api/v1/admin/customers/{$this->customerId}/export", null, 202)['job'];
        $this->services->exportWorker()->runOnce();
        self::assertSame('done', $this->getJson('/api/v1/admin/exports/' . $job['id'])['job']['status']);
        $this->services->mailWorker()->runOnce();
        // One more e-mail still waiting.
        Database::run($this->pdo, "INSERT INTO email_outbox (template, ref, to_email, to_name, subject, html_body, text_body, status, attempts, next_attempt_at, created_at)
            VALUES ('E08', ?, ?, ?, 'Děkujeme', '<p>Jana Nováková</p>', 'Jana Nováková', 'pending', 0, '2026-11-27 11:00:00', '2026-11-27 10:00:00')", ['reservation:' . $ids[0], self::EMAIL, self::NAME]);
        Database::run($this->pdo, 'INSERT INTO email_log (outbox_id, attempt, result, message, created_at) SELECT id, 1, \'error\', \'550 jana@example.cz unknown\', UTC_TIMESTAMP() FROM email_outbox WHERE template = \'E01\'');
    }

    /**
     * Every text column of every table, searched for the person's data.
     *
     * @return list<string>
     */
    private function leftovers(): array
    {
        $found = [];
        $columns = Database::all($this->pdo, "SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE() AND DATA_TYPE IN ('varchar', 'char', 'text', 'mediumtext', 'longtext', 'json') AND TABLE_NAME <> 'migrations'");
        foreach ($columns as $c) {
            foreach (['jana@example.cz', 'Nováková', 'Novákovou', self::PHONE_DIGITS, 'Lipová 99', 'chodí v pátek'] as $needle) {
                $n = (int) Database::run($this->pdo, "SELECT COUNT(*) FROM `{$c['TABLE_NAME']}` WHERE CAST(`{$c['COLUMN_NAME']}` AS CHAR) LIKE ?", ['%' . $needle . '%'])->fetchColumn();
                if ($n > 0) {
                    $found[] = "{$c['TABLE_NAME']}.{$c['COLUMN_NAME']} ~ {$needle}";
                }
            }
        }

        return $found;
    }

    public function testAnonymiseWipesThePersonEverywhereAndKeepsTheOrders(): void
    {
        $this->richCustomer();
        self::assertNotSame([], $this->leftovers(), 'fixture holds personal data');
        $before = Database::all($this->pdo, 'SELECT id, total_czk, item_count, status, pickup_date FROM reservations ORDER BY id');
        $items = $this->countRows('SELECT COUNT(*) FROM reservation_items');
        $exportFile = (string) Database::run($this->pdo, 'SELECT file_path FROM export_jobs')->fetchColumn();

        $wrong = $this->send('POST', "/api/v1/admin/customers/{$this->customerId}/anonymise", ['confirm_email' => 'jiny@example.cz'], 422);
        self::assertArrayHasKey('confirm_email', $wrong['error']['fields']);
        self::assertSame(self::NAME, Database::run($this->pdo, 'SELECT name FROM customers WHERE id = ?', [$this->customerId])->fetchColumn());

        $c = $this->send('POST', "/api/v1/admin/customers/{$this->customerId}/anonymise", ['confirm_email' => ' JANA@example.cz '], 200)['customer'];
        $anon = 'Anonymizovaný zákazník #' . $this->customerId;
        self::assertSame('anonymised', $c['state']);
        self::assertSame($anon, $c['name']);
        self::assertNull($c['email']);
        self::assertNull($c['phone']);
        self::assertNull($c['address']);
        self::assertNull($c['staffNote']);

        self::assertSame([], $this->leftovers());

        // customers
        $row = Database::run($this->pdo, 'SELECT * FROM customers WHERE id = ?', [$this->customerId])->fetch();
        self::assertSame([$anon, null, null, null], [$row['name'], $row['email'], $row['phone'], $row['staff_note']]);
        self::assertNotNull($row['anonymised_at']);
        // customer_accounts
        $acc = Database::run($this->pdo, 'SELECT * FROM customer_accounts WHERE id = ?', [$this->accountId])->fetch();
        self::assertSame('anonymized-' . $this->accountId . '@invalid', $acc['email']);
        self::assertNull($acc['password_hash']);
        self::assertNull($acc['email_verified_at']);
        self::assertNotNull($acc['closed_at']);
        // sessions, tokens, addresses, resets
        foreach (['customer_sessions', 'email_verifications', 'customer_addresses'] as $table) {
            self::assertSame(0, $this->countRows("SELECT COUNT(*) FROM {$table} WHERE account_id = {$this->accountId}"), $table);
        }
        self::assertSame(0, $this->countRows("SELECT COUNT(*) FROM password_resets WHERE purpose = 'customer' AND subject_id = {$this->accountId}"));
        self::assertSame(0, $this->countRows("SELECT COUNT(*) FROM login_attempts WHERE email = 'jana@example.cz'"));
        self::assertSame(0, $this->countRows("SELECT COUNT(*) FROM idempotency_keys WHERE response_body LIKE '%jana@%'"));
        // reservations: contact data and free texts gone, money and items kept
        $after = Database::all($this->pdo, 'SELECT id, total_czk, item_count, status, pickup_date FROM reservations ORDER BY id');
        self::assertSame($before, $after);
        self::assertSame($items, $this->countRows('SELECT COUNT(*) FROM reservation_items'));
        foreach (Database::all($this->pdo, 'SELECT * FROM reservations') as $r) {
            self::assertSame([$anon, null, null, null], [$r['customer_name'], $r['customer_email'], $r['customer_phone'], $r['note']]);
        }
        self::assertNull(Database::run($this->pdo, 'SELECT cancel_reason FROM reservations WHERE id = ?', [$this->reservationIds[1]])->fetchColumn());
        // email_outbox + email_log
        self::assertSame(0, $this->countRows("SELECT COUNT(*) FROM email_outbox WHERE to_email <> 'anonymizovano@invalid'"));
        self::assertSame(0, $this->countRows("SELECT COUNT(*) FROM email_outbox WHERE html_body <> '' OR text_body <> '' OR to_name IS NOT NULL"));
        self::assertSame('cancelled', Database::run($this->pdo, "SELECT status FROM email_outbox WHERE template = 'E08'")->fetchColumn(), 'never sent later');
        self::assertSame(0, $this->countRows('SELECT COUNT(*) FROM email_log WHERE message IS NOT NULL'));
        // audit_log: the action without personal data
        $entry = Database::run($this->pdo, "SELECT * FROM audit_log WHERE action = 'customer.anonymise'")->fetch();
        self::assertSame((string) $this->customerId, $entry['entity_id']);
        self::assertSame(['orders' => 2], json_decode((string) $entry['after_json'], true), 'MySQL normalises JSON text, MariaDB keeps it as written');
        // export_jobs: the earlier GDPR export (file + row) is gone
        self::assertSame(0, $this->countRows('SELECT COUNT(*) FROM export_jobs'));
        self::assertFileDoesNotExist(sys_get_temp_dir() . '/bakery-test-exports/' . $exportFile);

        // Irreversible and effective.
        self::assertSame('already_anonymised', $this->send('POST', "/api/v1/admin/customers/{$this->customerId}/anonymise", ['confirm_email' => self::EMAIL], 409)['error']['code']);
        $this->send('POST', "/api/v1/admin/customers/{$this->customerId}/block", null, 409);
        $this->newBrowser();
        self::assertSame(401, $this->customerLogin()->getStatusCode());
        // The orders still count for the statistics, under the anonymous name.
        $this->loginOwner();
        $list = $this->getJson('/api/v1/admin/customers?state=anonymised');
        self::assertSame([$anon], array_column($list['customers'], 'name'));
        self::assertNull($list['customers'][0]['email']);
        self::assertSame(1, $this->getJson('/api/v1/admin/stats/summary?from=2026-11-28&to=2026-11-28')['kpis']['orders']['value']);
        // The same e-mail can sign up again as a new customer.
        $this->newBrowser();
        self::assertSame(201, $this->signUp()->getStatusCode());
        self::assertNotSame($this->customerId, (int) Database::run($this->pdo, 'SELECT customer_id FROM customer_accounts WHERE email = ?', [self::EMAIL])->fetchColumn());
    }

    public function testDeleteOnlyWithoutOrders(): void
    {
        $this->richCustomer();
        $error = $this->send('DELETE', "/api/v1/admin/customers/{$this->customerId}", ['confirm_email' => self::EMAIL], 409)['error'];
        self::assertSame('has_orders', $error['code']);
        self::assertSame(1, $this->countRows("SELECT COUNT(*) FROM customers WHERE id = {$this->customerId}"));
        self::assertFalse($this->getJson("/api/v1/admin/customers/{$this->customerId}")['customer']['canDelete']);
    }

    public function testDeleteRemovesEveryRowOfACustomerWithoutOrders(): void
    {
        $this->registered('lukas@example.cz');
        $customerId = (int) Database::run($this->pdo, "SELECT customer_id FROM customer_accounts WHERE email = 'lukas@example.cz'")->fetchColumn();
        $accountId = (int) Database::run($this->pdo, "SELECT id FROM customer_accounts WHERE email = 'lukas@example.cz'")->fetchColumn();
        Database::run($this->pdo, "INSERT INTO customer_addresses (account_id, street, city, postcode, is_default, created_at) VALUES (?, 'Dlouhá 1', 'Praha', '11000', 1, UTC_TIMESTAMP())", [$accountId]);
        $this->request('POST', '/api/v1/auth/forgot-password', ['email' => 'lukas@example.cz']);
        $this->loginOwner();
        $this->send('POST', "/api/v1/admin/customers/{$customerId}/export", null, 202);
        $this->services->exportWorker()->runOnce();

        $this->send('DELETE', "/api/v1/admin/customers/{$customerId}", ['confirm_email' => 'nekdo@jiny.cz'], 422);
        self::assertSame(204, $this->request('DELETE', "/api/v1/admin/customers/{$customerId}", ['confirm_email' => 'lukas@example.cz'])->getStatusCode());
        self::assertSame(0, $this->countRows("SELECT COUNT(*) FROM customers WHERE id = {$customerId}"));
        foreach (['customer_accounts' => 'id', 'customer_sessions' => 'account_id', 'email_verifications' => 'account_id', 'customer_addresses' => 'account_id'] as $table => $col) {
            self::assertSame(0, $this->countRows("SELECT COUNT(*) FROM {$table} WHERE {$col} = {$accountId}"), $table);
        }
        self::assertSame(0, $this->countRows("SELECT COUNT(*) FROM password_resets WHERE purpose = 'customer' AND subject_id = {$accountId}"));
        self::assertSame([], Database::all($this->pdo, "SELECT id, template, to_email, status FROM email_outbox WHERE to_email = 'lukas@example.cz' OR text_body LIKE '%lukas%'"));
        self::assertSame(0, $this->countRows('SELECT COUNT(*) FROM export_jobs'));
        self::assertSame(1, $this->countRows("SELECT COUNT(*) FROM audit_log WHERE action = 'customer.delete' AND entity_id = '{$customerId}' AND after_json IS NULL"));
        $this->send('GET', "/api/v1/admin/customers/{$customerId}", null, 404);
    }

    public function testGuestWithoutE_mailIsConfirmedByCustomerNumber(): void
    {
        $guest = $this->customerRow('Telefonní Host', null, '+420733111222');
        $this->loginOwner();
        $this->send('POST', "/api/v1/admin/customers/{$guest}/anonymise", ['confirm_email' => 'x@y.cz'], 422);
        $this->send('POST', "/api/v1/admin/customers/{$guest}/anonymise", ['confirm_email' => (string) $guest], 200);
        self::assertNull(Database::run($this->pdo, 'SELECT phone FROM customers WHERE id = ?', [$guest])->fetchColumn());
    }

    public function testExportZipHasEverythingAndOnlyTheRequesterDownloadsIt(): void
    {
        $this->richCustomer();
        $jobId = (int) Database::run($this->pdo, 'SELECT id FROM export_jobs')->fetchColumn();
        $job = $this->getJson("/api/v1/admin/exports/{$jobId}")['job'];
        self::assertSame(100, $job['progress']);
        self::assertSame("zakaznik-{$this->customerId}-osobni-udaje-2026-11-27.zip", $job['fileName']);
        self::assertSame('2026-11-28T11:00:00+01:00', $job['expiresAt'], 'link valid 24 h');

        $response = $this->request('GET', "/api/v1/admin/exports/{$jobId}/download");
        self::assertSame(200, $response->getStatusCode());
        self::assertSame('application/zip', $response->getHeaderLine('Content-Type'));
        self::assertStringContainsString('attachment; filename="zakaznik-', $response->getHeaderLine('Content-Disposition'));
        $zipPath = tempnam(sys_get_temp_dir(), 'zip');
        file_put_contents($zipPath, (string) $response->getBody());
        $zip = new \ZipArchive();
        self::assertTrue($zip->open($zipPath));
        $names = [];
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $names[] = $zip->getNameIndex($i);
        }
        sort($names);
        self::assertSame(['README.txt', 'adresy.csv', 'data.json', 'emaily.csv', 'objednavky.csv', 'polozky-objednavek.csv', 'profil.csv'], $names);
        $data = json_decode((string) $zip->getFromName('data.json'), true);
        self::assertSame(self::NAME, $data['profil']['jmeno']);
        self::assertSame('Paní Nováková chodí v pátek', $data['profil']['poznamka_prodejny'], 'the staff note is part of the export');
        self::assertSame('Lipová 99', $data['adresy'][0]['ulice']);
        self::assertCount(2, $data['objednavky']);
        self::assertSame('Zabalit zvlášť pro paní Novákovou', $data['objednavky'][0]['poznamka']);
        self::assertNotEmpty($data['emaily']);
        $csv = (string) $zip->getFromName('objednavky.csv');
        self::assertStringStartsWith("\u{FEFF}cislo;vytvoreno;na_den", $csv);
        $zip->close();
        unlink($zipPath);

        // The file sits outside the web root under a random name.
        $file = (string) Database::run($this->pdo, 'SELECT file_path FROM export_jobs WHERE id = ?', [$jobId])->fetchColumn();
        self::assertMatchesRegularExpression('/^[a-f0-9]{32}\.zip$/', $file);
        self::assertFileExists(sys_get_temp_dir() . '/bakery-test-exports/' . $file);
        self::assertFileDoesNotExist(dirname(__DIR__, 2) . '/public/' . $file);

        // Another owner can't see or download it; a seller can't even start one.
        $this->createStaff('druhy@test.cz', 'heslo-druhy-1', 'majitel');
        $this->newBrowser();
        $this->login('druhy@test.cz', 'heslo-druhy-1');
        $this->send('GET', "/api/v1/admin/exports/{$jobId}", null, 404);
        $this->send('GET', "/api/v1/admin/exports/{$jobId}/download", null, 404);
        $this->loginAs('prodavac');
        $this->send('POST', "/api/v1/admin/customers/{$this->customerId}/export", null, 403);

        // After 24 hours the link is dead and the worker deletes the file.
        $this->loginOwner();
        $this->clock->advance('+24 hours');
        $this->loginOwner();
        self::assertSame('expired', $this->getJson("/api/v1/admin/exports/{$jobId}")['job']['status']);
        self::assertSame('export_expired', $this->send('GET', "/api/v1/admin/exports/{$jobId}/download", null, 410)['error']['code']);
        self::assertSame(1, $this->services->exportWorker()->runOnce()['purged']);
        self::assertFileDoesNotExist(sys_get_temp_dir() . '/bakery-test-exports/' . $file);
        $this->send('GET', "/api/v1/admin/exports/{$jobId}", null, 404);
    }

    public function testExportInProgressAndFailedStates(): void
    {
        $id = $this->customerRow('Zmizelý Zákazník', 'z@example.cz');
        $this->loginOwner();
        $job = $this->send('POST', "/api/v1/admin/customers/{$id}/export", null, 202)['job'];
        self::assertSame(['queued', 0, null], [$job['status'], $job['progress'], $job['downloadUrl']]);
        self::assertSame('export_not_ready', $this->send('GET', '/api/v1/admin/exports/' . $job['id'] . '/download', null, 409)['error']['code']);
        // The customer row disappears before the worker runs: the job fails with a retry message.
        $this->pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
        Database::run($this->pdo, 'DELETE FROM customers WHERE id = ?', [$id]);
        $this->pdo->exec('SET FOREIGN_KEY_CHECKS = 1');
        self::assertSame(['done' => 0, 'failed' => 1, 'purged' => 0], $this->services->exportWorker()->runOnce());
        $failed = $this->getJson('/api/v1/admin/exports/' . $job['id'])['job'];
        self::assertSame('failed', $failed['status']);
        self::assertSame('Export se nepodařilo připravit. Zkuste to znovu.', $failed['error']);
        self::assertSame([], glob(sys_get_temp_dir() . '/bakery-test-exports/*') ?: [], 'no half-written file left');

        // At most 3 open exports per person.
        $other = $this->customerRow('Další', 'd@example.cz');
        for ($i = 0; $i < 3; $i++) {
            $this->send('POST', "/api/v1/admin/customers/{$other}/export", null, 202);
        }
        self::assertSame('too_many_exports', $this->send('POST', "/api/v1/admin/customers/{$other}/export", null, 429)['error']['code']);
    }

    protected function setUp(): void
    {
        parent::setUp();
        foreach (glob(sys_get_temp_dir() . '/bakery-test-exports/*') ?: [] as $file) {
            unlink($file);
        }
    }
}
