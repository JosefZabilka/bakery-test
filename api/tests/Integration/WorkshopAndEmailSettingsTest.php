<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\AppFactory;
use Bakery\Services;
use Bakery\Support\Database;
use Bakery\Support\DatabaseServer;

/** Dílna PIN + bakers (U04), E-maily (N01–N10), Zprávy (G01/G02), Stav systému (U06/U07). */
final class WorkshopAndEmailSettingsTest extends AdminPhase4TestCase
{
    public function testOwnerSetsTheWorkshopPinOnlyAsAHash(): void
    {
        $this->loginOwner();
        self::assertFalse($this->getJson('/api/v1/admin/workshop')['device']['pinSet']);
        foreach (['123', '12345', 'abcd', 1234] as $bad) {
            self::assertArrayHasKey('pin', $this->send('PUT', '/api/v1/admin/workshop/pin', ['pin' => $bad], 422)['error']['fields']);
        }
        $this->send('PUT', '/api/v1/admin/workshop/pin', ['pin' => '1234'], 422);
        $device = $this->send('PUT', '/api/v1/admin/workshop/pin', ['pin' => '4826'], 200)['device'];
        self::assertTrue($device['pinSet']);
        self::assertSame('Test majitel', $device['pinChangedBy']);
        $hash = (string) Database::run($this->pdo, 'SELECT pin_hash FROM workshop_devices')->fetchColumn();
        self::assertTrue(password_verify('4826', $hash));
        self::assertStringNotContainsString('4826', (string) Database::run($this->pdo, "SELECT CONCAT(COALESCE(before_json, ''), COALESCE(after_json, '')) FROM audit_log WHERE action = 'workshop.pin_changed'")->fetchColumn());

        // A new PIN lifts a lock and resets the counter.
        Database::run($this->pdo, "UPDATE workshop_devices SET failed_attempts = 5, locked_until = '2026-11-27 12:00:00'");
        self::assertTrue($this->getJson('/api/v1/admin/workshop')['device']['locked']);
        $this->send('PUT', '/api/v1/admin/workshop/pin', ['pin' => '7391'], 200);
        self::assertSame(1, $this->countRows('SELECT COUNT(*) FROM workshop_devices WHERE failed_attempts = 0 AND locked_until IS NULL'));
        self::assertSame(1, $this->countRows('SELECT COUNT(*) FROM workshop_devices'), 'one shared device');
    }

    public function testBakersAreUsersWithRolePekarPlusFreeNames(): void
    {
        $this->createStaff('pekar@test.cz', 'heslo-pekar-1', 'pekar');
        $this->createStaff('blok@test.cz', 'heslo-blok-1', 'pekar', 'blocked');
        $this->loginOwner();
        $bakers = $this->send('PUT', '/api/v1/admin/workshop/bakers', ['names' => ['  Honza ', 'Marie']], 200)['bakers'];
        self::assertSame([['Test pekar', 'user'], ['Honza', 'name'], ['Marie', 'name']], array_map(static fn(array $b): array => [$b['name'], $b['source']], $bakers));
        $this->send('PUT', '/api/v1/admin/workshop/bakers', ['names' => ['Honza', 'honza']], 422);
        $this->send('PUT', '/api/v1/admin/workshop/bakers', ['names' => ['']], 422);
        $this->send('PUT', '/api/v1/admin/workshop/bakers', ['names' => 'Honza'], 422);
        self::assertSame(['Test pekar', 'Honza', 'Marie'], array_column($this->getJson('/api/v1/admin/workshop/bakers')['bakers'], 'name'));
    }

    public function testTemplatesListMandatoryAndToggles(): void
    {
        $this->loginOwner();
        $data = $this->getJson('/api/v1/admin/email-templates');
        $t = array_column($data['templates'], null, 'key');
        self::assertSame(['E01', 'E02', 'E03', 'E04', 'E05', 'E06', 'E07', 'E08'], array_keys($t));
        foreach (['E01', 'E02', 'E06', 'E07'] as $key) {
            self::assertTrue($t[$key]['mandatory']);
            self::assertSame('template_mandatory', $this->send('PATCH', "/api/v1/admin/email-templates/{$key}", ['enabled' => false], 409)['error']['code']);
        }
        self::assertFalse($data['allOptionalOff']);
        self::assertSame(['mode' => 'simulation', 'connected' => true], $data['sending']);

        $row = $this->send('PATCH', '/api/v1/admin/email-templates/E08', ['enabled' => false], 200);
        self::assertFalse($row['template']['enabled']);
        foreach (['E03', 'E04', 'E05'] as $key) {
            $last = $this->send('PATCH', "/api/v1/admin/email-templates/{$key}", ['enabled' => false], 200);
        }
        self::assertTrue($last['allOptionalOff']);
        self::assertSame('0', Database::run($this->pdo, "SELECT `value` FROM settings WHERE `key` = 'email_e08_enabled'")->fetchColumn());
        $this->send('PATCH', '/api/v1/admin/email-templates/E08', ['enabled' => 'no'], 422);
        self::assertSame(404, $this->request('PATCH', '/api/v1/admin/email-templates/E09', ['enabled' => true])->getStatusCode());
        // Undo = the old value back.
        self::assertTrue($this->send('PATCH', '/api/v1/admin/email-templates/E08', ['enabled' => true], 200)['template']['enabled']);
        self::assertSame(5, $this->countRows("SELECT COUNT(*) FROM audit_log WHERE action = 'email_template.toggle'"));
    }

    public function testE08OffMeansNoThankYouAfterVydat(): void
    {
        $this->loginOwner();
        $this->send('PATCH', '/api/v1/admin/email-templates/E08', ['enabled' => false], 200);
        $this->newBrowser();
        $number = $this->reserve()['number'];
        $id = (int) Database::run($this->pdo, 'SELECT id FROM reservations WHERE number = ?', [$number])->fetchColumn();
        $this->loginOwner();
        $this->send('POST', "/api/v1/admin/reservations/{$id}/hand-over", null, 200);
        self::assertSame([], $this->outbox('E08'));
    }

    public function testLastSentAndNotConnectedState(): void
    {
        Database::run($this->pdo, "INSERT INTO email_outbox (template, to_email, subject, html_body, text_body, status, attempts, next_attempt_at, created_at, sent_at)
            VALUES ('E07b', 'a@b.cz', 's', '', '', 'sent', 1, '2026-11-26 08:00:00', '2026-11-26 08:00:00', '2026-11-26 08:00:05')");
        $this->loginOwner();
        $t = array_column($this->getJson('/api/v1/admin/email-templates')['templates'], null, 'key');
        self::assertSame('2026-11-26T09:00:05+01:00', $t['E07']['lastSentAt'], 'E07b counts for E07');
        self::assertNull($t['E02']['lastSentAt']);

        $this->services = new Services($this->config()->with(['MAIL_HOST' => '', 'MAIL_LOCAL_METHOD' => 'mail']), $this->pdo, $this->clock, $this->mailer);
        $this->app = AppFactory::create($this->services);
        self::assertSame(['mode' => 'mail', 'connected' => true], $this->getJson('/api/v1/admin/email-templates')['sending'], 'no SMTP: the hosting\'s mail()');
        self::assertSame('ok', $this->getJson('/api/v1/admin/system-status')['mail']['state']);
        $this->services = new Services($this->config()->with(['MAIL_HOST' => '', 'MAIL_LOCAL_METHOD' => 'off']), $this->pdo, $this->clock, $this->mailer);
        $this->app = AppFactory::create($this->services);
        self::assertSame(['mode' => 'off', 'connected' => false], $this->getJson('/api/v1/admin/email-templates')['sending']);
        self::assertSame('not_connected', $this->getJson('/api/v1/admin/system-status')['mail']['state']);
        $this->services = new Services($this->config()->with(['MAIL_HOST' => 'smtp.example.cz']), $this->pdo, $this->clock, $this->mailer);
        $this->app = AppFactory::create($this->services);
        self::assertSame('smtp', $this->getJson('/api/v1/admin/email-templates')['sending']['mode']);
    }

    public function testEmailLogShowsStatesSearchAndPaging(): void
    {
        $rows = [
            ['E02', 'jana@example.cz', 'Jana', 'Rezervace č. 2401 je přijatá', 'sent', null],
            ['E02', 'petr@example.cz', 'Petr', 'Rezervace č. 2402 je přijatá', 'failed', 'SMTP 550 mailbox unavailable'],
            ['E07b', 'jana@example.cz', 'Jana', 'Rezervace č. 2401 je zrušená', 'pending', null],
            ['E08', 'jana@example.cz', 'Jana', 'Děkujeme', 'cancelled', null],
            ['staff_invitation', 'eva@test.cz', 'Eva', 'Pozvánka do administrace', 'sent', null],
        ];
        foreach ($rows as [$template, $to, $name, $subject, $status, $error]) {
            Database::run($this->pdo, 'INSERT INTO email_outbox (template, to_email, to_name, subject, html_body, text_body, status, attempts, last_error, next_attempt_at, created_at)
                VALUES (?, ?, ?, ?, \'\', \'\', ?, 1, ?, \'2026-11-27 09:00:00\', \'2026-11-27 09:00:00\')', [$template, $to, $name, $subject, $status, $error]);
        }
        $this->loginAs('prodavac');
        $log = $this->getJson('/api/v1/admin/email-log');
        self::assertSame(['queued' => 1, 'sent' => 0, 'simulated' => 2, 'failed' => 1, 'cancelled' => 1, 'total' => 5], $log['counts']);
        self::assertSame('Pozvánka do administrace', $log['messages'][0]['templateName']);
        self::assertSame('Rezervace zrušena', $log['messages'][2]['templateName']);
        $failed = $this->getJson('/api/v1/admin/email-log?status=failed')['messages'];
        self::assertCount(1, $failed);
        self::assertSame('SMTP 550 mailbox unavailable', $failed[0]['error']);
        self::assertSame(['petr@example.cz', 'Petr'], [$failed[0]['to']['email'], $failed[0]['to']['name']]);
        self::assertCount(3, $this->getJson('/api/v1/admin/email-log?q=jana')['messages']);
        self::assertCount(1, $this->getJson('/api/v1/admin/email-log?template=E07&q=2401')['messages']);
        self::assertCount(2, $this->getJson('/api/v1/admin/email-log?template=E02')['messages']);
        self::assertSame([], $this->getJson('/api/v1/admin/email-log?status=sent')['messages'], 'nothing really sent in simulation');
        $this->send('GET', '/api/v1/admin/email-log?status=bogus', null, 422);

        for ($i = 0; $i < 30; $i++) {
            Database::run($this->pdo, "INSERT INTO email_outbox (template, to_email, subject, html_body, text_body, status, attempts, next_attempt_at, created_at) VALUES ('E02', 'x@y.cz', 's', '', '', 'sent', 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())");
        }
        $page2 = $this->getJson('/api/v1/admin/email-log?page=2');
        self::assertCount(10, $page2['messages']);
        self::assertFalse($page2['hasMore']);
        self::assertTrue($this->getJson('/api/v1/admin/email-log')['hasMore']);
    }

    public function testSystemStatusReportsWorkersAndLastWebReservation(): void
    {
        $this->loginOwner();
        $status = $this->getJson('/api/v1/admin/system-status');
        self::assertSame('ok', $status['api']['state']);
        self::assertSame(DatabaseServer::of($this->pdo)->name(), $status['database']['version']);
        self::assertMatchesRegularExpression('/^(MySQL|MariaDB) \d+\.\d+/', $status['database']['version']);
        self::assertSame('ok', $status['mail']['state']);
        self::assertNull($status['web']['lastReservation']);

        $this->newBrowser();
        $number = $this->reserve()['number'];
        $this->clock->advance('+6 minutes');
        $this->loginOwner();
        $status = $this->getJson('/api/v1/admin/system-status');
        self::assertSame($number, $status['web']['lastReservation']['number']);
        self::assertSame('stalled', $status['mail']['state'], 'an E02 waits longer than 5 minutes');
        self::assertSame(1, $status['mail']['overdue']);
        $this->services->mailWorker()->runOnce();
        self::assertSame('ok', $this->getJson('/api/v1/admin/system-status')['mail']['state']);

        $this->loginAs('vedouci');
        self::assertSame(403, $this->request('GET', '/api/v1/admin/system-status')->getStatusCode());
    }

    public function testLargeOrderThresholdIsOneSharedSetting(): void
    {
        $this->loginOwner();
        self::assertSame(['minQty' => 20, 'minTotalCzk' => 1500], $this->getJson('/api/v1/admin/settings/large-orders')['largeOrders']);
        $fields = $this->send('PUT', '/api/v1/admin/settings/large-orders', ['minQty' => 0, 'minTotalCzk' => '1500'], 422)['error']['fields'];
        self::assertSame(['minQty', 'minTotalCzk'], array_keys($fields));
        self::assertSame(['minQty' => 30, 'minTotalCzk' => 2000], $this->send('PUT', '/api/v1/admin/settings/large-orders', ['minQty' => 30, 'minTotalCzk' => 2000], 200)['largeOrders']);
        // The same values drive the stricter self-cancel rule of phase 3 (PickupRules).
        self::assertSame(['minQty' => 30, 'minTotalCzk' => 2000], $this->services->calendar()->rules()->toArray()['largeOrder']);
    }
}
