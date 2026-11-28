<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Support\Database;

/** Zákazníci list, detail, note, block (K01–K09, K15–K17). */
final class CustomerAdminTest extends AdminPhase4TestCase
{
    private int $jana;
    private int $lukas;
    private int $karel;

    protected function setUp(): void
    {
        parent::setUp();
        $this->jana = $this->customerRow('Jana Dvořáková', 'jana@example.cz', '+420601234567');
        $this->accountFor($this->jana, 'jana@example.cz', '2026-03-01 08:00:00');
        $this->lukas = $this->customerRow('Lukáš Novák', 'lukas@example.cz', '+420777888999');
        $this->accountFor($this->lukas, 'lukas@example.cz', '2026-11-20 08:00:00');
        $this->karel = $this->customerRow('Karel Adam', 'karel@example.cz');
        $this->accountFor($this->karel, 'karel@example.cz', '2026-05-01 08:00:00');
        $guest = $this->customerRow('Host Bez Účtu', 'host@example.cz');

        // Jana: 5 orders (one cancelled), Karel: 1, Lukáš: none, the guest is not listed.
        foreach (['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23'] as $day) {
            $this->order($this->jana, $day, [[$this->bread, 2]]);
        }
        $this->order($this->jana, '2026-11-24', [[$this->vanocka, 1]], 'cancelled');
        $this->order($this->jana, '2026-11-25', [[$this->roll, 10]], 'picked_up');
        $this->order($this->karel, '2026-11-26', [[$this->vanocka, 3]], 'new');
        $this->order($guest, '2026-11-26', [[$this->bread, 1]]);
    }

    public function testListAggregatesSortsAndCountsTabs(): void
    {
        $this->loginOwner();
        $data = $this->getJson('/api/v1/admin/customers');
        self::assertSame(['all' => 3, 'active' => 3, 'blocked' => 0, 'anonymised' => 0], $data['counts']);
        self::assertSame(['Karel Adam', 'Jana Dvořáková', 'Lukáš Novák'], array_column($data['customers'], 'name'), 'last order desc, no order last');
        $jana = $data['customers'][1];
        self::assertSame(5, $jana['orders'], 'cancelled ones are not orders');
        self::assertSame(4 * 178 + 50, $jana['spentCzk']);
        self::assertSame('JD', $jana['initials']);
        self::assertSame('active', $jana['state']);
        self::assertSame('2026-03-01T09:00:00+01:00', $jana['registeredAt']);

        self::assertSame(['Jana Dvořáková', 'Karel Adam', 'Lukáš Novák'], array_column($this->getJson('/api/v1/admin/customers?sort=spent')['customers'], 'name'));
        self::assertSame(['Jana Dvořáková', 'Karel Adam', 'Lukáš Novák'], array_column($this->getJson('/api/v1/admin/customers?sort=name')['customers'], 'name'));
        self::assertSame(['Lukáš Novák', 'Karel Adam', 'Jana Dvořáková'], array_column($this->getJson('/api/v1/admin/customers?sort=registered')['customers'], 'name'));
        self::assertSame(['Lukáš Novák', 'Karel Adam', 'Jana Dvořáková'], array_column($this->getJson('/api/v1/admin/customers?sort=orders&dir=asc')['customers'], 'name'));
        self::assertSame(['Lukáš Novák'], array_column($this->getJson('/api/v1/admin/customers?orders=none')['customers'], 'name'));
        self::assertSame(['Karel Adam'], array_column($this->getJson('/api/v1/admin/customers?orders=1-4')['customers'], 'name'));
        self::assertSame(['Jana Dvořáková'], array_column($this->getJson('/api/v1/admin/customers?orders=5plus')['customers'], 'name'));
        $this->send('GET', '/api/v1/admin/customers?sort=email', null, 422);
        $this->send('GET', '/api/v1/admin/customers?per_page=100', null, 422);
    }

    public function testSearchIgnoresDiacriticsAndMatchesPhoneDigits(): void
    {
        $this->loginOwner();
        self::assertSame(['Jana Dvořáková'], array_column($this->getJson('/api/v1/admin/customers?q=dvorakova')['customers'], 'name'));
        self::assertSame(['Lukáš Novák'], array_column($this->getJson('/api/v1/admin/customers?q=' . rawurlencode('LUKAS'))['customers'], 'name'));
        self::assertSame(['Jana Dvořáková'], array_column($this->getJson('/api/v1/admin/customers?q=' . rawurlencode('601 234'))['customers'], 'name'));
        self::assertSame(['Karel Adam'], array_column($this->getJson('/api/v1/admin/customers?q=karel%40')['customers'], 'name'));
        $none = $this->getJson('/api/v1/admin/customers?q=zzz');
        self::assertSame([], $none['customers']);
        self::assertSame(0, $none['counts']['all']);
        self::assertSame([], $this->getJson('/api/v1/admin/customers?q=' . rawurlencode('_%'))['customers'], 'LIKE wildcards are escaped');
    }

    public function testPagination(): void
    {
        for ($i = 0; $i < 11; $i++) {
            $id = $this->customerRow('Zákazník ' . $i, "z{$i}@example.cz");
            $this->accountFor($id, "z{$i}@example.cz");
        }
        $this->loginOwner();
        $first = $this->getJson('/api/v1/admin/customers?sort=name');
        self::assertCount(10, $first['customers']);
        self::assertSame(14, $first['total']);
        self::assertTrue($first['hasMore']);
        $second = $this->getJson('/api/v1/admin/customers?sort=name&page=2');
        self::assertCount(4, $second['customers']);
        self::assertFalse($second['hasMore']);
        self::assertSame([], array_intersect(array_column($first['customers'], 'id'), array_column($second['customers'], 'id')));
        self::assertCount(14, $this->getJson('/api/v1/admin/customers?per_page=25')['customers']);
    }

    public function testDetailMetricsAndHistory(): void
    {
        $this->loginOwner();
        $c = $this->getJson("/api/v1/admin/customers/{$this->jana}")['customer'];
        self::assertSame('jana@example.cz', $c['email']);
        self::assertSame('+420601234567', $c['phone']);
        self::assertSame(['orders' => 5, 'cancelled' => 1, 'spentCzk' => 762, 'averageCzk' => 152], array_intersect_key($c['metrics'], array_flip(['orders', 'cancelled', 'spentCzk', 'averageCzk'])));
        self::assertSame('2026-11-25', $c['metrics']['lastOrder']['pickupDate']);
        self::assertFalse($c['canDelete']);
        self::assertNull($c['staffNote']);
        self::assertNotNull($c['account']);

        $history = $this->getJson("/api/v1/admin/customers/{$this->jana}/orders");
        self::assertSame(6, $history['total']);
        self::assertSame('2026-11-25', $history['orders'][0]['pickupDate']);
        self::assertSame("10\u{00A0}× Rohlík", $history['orders'][0]['itemsSummary']);
        self::assertSame('pickup', $history['orders'][0]['fulfilment']);

        $new = $this->getJson("/api/v1/admin/customers/{$this->lukas}")['customer'];
        self::assertSame(0, $new['metrics']['orders']);
        self::assertNull($new['metrics']['lastOrder']);
        self::assertTrue($new['canDelete']);
        self::assertSame([], $this->getJson("/api/v1/admin/customers/{$this->lukas}/orders")['orders']);
        $this->send('GET', '/api/v1/admin/customers/999999', null, 404);

        // "Zobrazit všechny" → Rezervace filtered by the customer.
        $all = $this->getJson("/api/v1/admin/reservations?customer_id={$this->jana}");
        self::assertCount(6, $all['reservations']);
        self::assertSame(1, $all['counts']['cancelled']);
        $this->send('GET', '/api/v1/admin/reservations?customer_id=abc', null, 422);
    }

    public function testStaffNoteIsSavedButNeverShownOnTheWeb(): void
    {
        $this->loginOwner();
        $c = $this->send('PATCH', "/api/v1/admin/customers/{$this->lukas}", ['staff_note' => "Volat po 15:00.\r\nAlergie na ořechy"], 200)['customer'];
        self::assertSame("Volat po 15:00.\nAlergie na ořechy", $c['staffNote']);
        $this->send('PATCH', "/api/v1/admin/customers/{$this->lukas}", ['staff_note' => str_repeat('a', 1001)], 422);
        self::assertStringNotContainsString('15:00', (string) Database::run($this->pdo, "SELECT after_json FROM audit_log WHERE action = 'customer.note'")->fetchColumn());

        // The customer's own profile (phase 3) never contains it.
        Database::run($this->pdo, 'UPDATE customer_accounts SET password_hash = ? WHERE customer_id = ?', [password_hash(self::PASSWORD, PASSWORD_ARGON2ID), $this->lukas]);
        $this->newBrowser();
        self::assertSame(200, $this->customerLogin('lukas@example.cz')->getStatusCode());
        $me = (string) $this->request('GET', '/api/v1/me')->getBody();
        self::assertStringNotContainsString('Volat', $me);
        self::assertStringNotContainsString('staff', strtolower($me));

        $this->loginOwner();
        self::assertNull($this->send('PATCH', "/api/v1/admin/customers/{$this->lukas}", ['staff_note' => '  '], 200)['customer']['staffNote']);
    }

    public function testBlockRefusesLoginAndWebReservationsAndUnblockIsTheUndo(): void
    {
        Database::run($this->pdo, 'UPDATE customer_accounts SET password_hash = ? WHERE customer_id = ?', [password_hash(self::PASSWORD, PASSWORD_ARGON2ID), $this->jana]);
        $this->newBrowser();
        self::assertSame(200, $this->customerLogin('jana@example.cz')->getStatusCode());
        $customerJar = $this->cookies;

        $this->loginOwner();
        $c = $this->send('POST', "/api/v1/admin/customers/{$this->jana}/block", null, 200)['customer'];
        self::assertSame('blocked', $c['state']);
        self::assertSame('Test majitel', $c['account']['blockedBy']);
        self::assertSame(0, $this->countRows('SELECT COUNT(*) FROM customer_sessions s JOIN customer_accounts a ON a.id = s.account_id WHERE a.customer_id = ' . $this->jana));
        self::assertSame(1, $this->getJson('/api/v1/admin/customers?state=blocked')['total']);
        self::assertSame(['Jana Dvořáková'], array_column($this->getJson('/api/v1/admin/customers?state=blocked')['customers'], 'name'));
        // Existing orders stay as they were.
        self::assertSame(0, $this->countRows("SELECT COUNT(*) FROM reservations WHERE customer_id = {$this->jana} AND status = 'cancelled' AND cancel_source <> 'staff'"));

        $this->cookies = $customerJar;
        self::assertSame(401, $this->request('GET', '/api/v1/me')->getStatusCode(), 'sessions revoked');
        $this->newBrowser();
        $login = $this->customerLogin('jana@example.cz');
        self::assertSame(401, $login->getStatusCode());
        self::assertSame('invalid_credentials', $this->json($login)['error']['code'], 'same answer as a wrong password');
        $this->newBrowser();
        $refused = $this->submit(['customer' => ['name' => 'Jana', 'email' => 'JANA@example.cz']]);
        self::assertSame(403, $refused->getStatusCode());
        self::assertSame('account_blocked', $this->json($refused)['error']['code']);

        $this->loginOwner();
        self::assertSame('active', $this->send('POST', "/api/v1/admin/customers/{$this->jana}/unblock", null, 200)['customer']['state']);
        $this->send('POST', "/api/v1/admin/customers/{$this->jana}/unblock", null, 200);
        $this->newBrowser();
        self::assertSame(200, $this->customerLogin('jana@example.cz')->getStatusCode());
        self::assertSame(['customer.block', 'customer.unblock'], array_column(Database::all($this->pdo, "SELECT action FROM audit_log WHERE entity_type = 'customer' ORDER BY id"), 'action'));

        $guest = (int) Database::run($this->pdo, "SELECT id FROM customers WHERE email = 'host@example.cz'")->fetchColumn();
        $this->loginOwner();
        self::assertSame('no_account', $this->send('POST', "/api/v1/admin/customers/{$guest}/block", null, 409)['error']['code']);
    }
}
