<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Support\Database;

final class ProductionTest extends ShopTestCase
{
    public function testDailyListMatchesActiveReservationsPlusEstimates(): void
    {
        $nine = $this->windowId(self::SAT, '09:00');
        $a = $this->reserve(['items' => [['productId' => $this->bread, 'qty' => 2], ['productId' => $this->roll, 'qty' => 10]]]);
        $this->reserve(['windowId' => $nine, 'items' => [['productId' => $this->roll, 'qty' => 6]], 'customer' => ['name' => 'Petr', 'email' => 'p@example.cz']]);
        $cancelled = $this->reserve(['windowId' => $nine, 'items' => [['productId' => $this->bread, 'qty' => 3]], 'customer' => ['name' => 'Eva', 'email' => 'e@example.cz']]);
        $this->reserve(['date' => '2026-11-29', 'items' => [['productId' => $this->bread, 'qty' => 1]]]);
        $this->request('POST', "/api/v1/public/reservations/{$cancelled['number']}/cancel", ['t' => $cancelled['token']]);

        $this->login();
        $phone = $this->request('POST', '/api/v1/admin/reservations', [
            'date' => self::SAT, 'windowId' => $this->windowId(self::SAT), 'items' => [['productId' => $this->vanocka, 'qty' => 4]],
            'customer' => ['name' => 'Karel', 'phone' => '777111222'],
        ]);
        self::assertSame(201, $phone->getStatusCode());
        $id = $this->countRows("SELECT id FROM reservations WHERE number = {$a['number']}");
        $this->request('POST', "/api/v1/admin/reservations/{$id}/hand-over");

        $saved = $this->request('PUT', '/api/v1/admin/production/' . self::SAT . '/estimates', ['items' => [
            ['productId' => $this->roll, 'qty' => 40], ['productId' => $this->hidden, 'qty' => 5],
        ]]);
        self::assertSame(200, $saved->getStatusCode(), (string) $saved->getBody());

        $list = $this->json($this->request('GET', '/api/v1/admin/production?date=' . self::SAT));
        $rows = array_column($list['products'], null, 'productId');
        self::assertSame(['reserved' => 2, 'estimate' => 0, 'total' => 2], array_intersect_key($rows[$this->bread], ['reserved' => 0, 'estimate' => 0, 'total' => 0]));
        self::assertSame(['reserved' => 16, 'estimate' => 40, 'total' => 56], array_intersect_key($rows[$this->roll], ['reserved' => 0, 'estimate' => 0, 'total' => 0]));
        self::assertSame(4, $rows[$this->vanocka]['reserved']);
        self::assertSame(5, $rows[$this->hidden]['total']);
        self::assertCount(2, $rows[$this->roll]['orders']);
        self::assertSame(['reserved' => 22, 'large' => 0, 'estimate' => 45, 'total' => 67, 'baked' => 0, 'packed' => 0, 'orders' => 3], $list['totals']);

        // Cross-check against the reservations themselves.
        $fromReservations = (int) Database::run($this->pdo, "SELECT SUM(ri.qty) FROM reservation_items ri JOIN reservations r ON r.id = ri.reservation_id
            WHERE r.pickup_date = ? AND r.status IN ('new', 'confirmed', 'picked_up')", [self::SAT])->fetchColumn();
        self::assertSame($fromReservations, $list['totals']['reserved']);

        // qty 0 removes an estimate; bad input is rejected.
        $this->request('PUT', '/api/v1/admin/production/' . self::SAT . '/estimates', ['items' => [['productId' => $this->hidden, 'qty' => 0]]]);
        self::assertSame(40, $this->json($this->request('GET', '/api/v1/admin/production?date=' . self::SAT))['totals']['estimate']);
        self::assertSame(422, $this->request('PUT', '/api/v1/admin/production/' . self::SAT . '/estimates', ['items' => [['productId' => $this->roll, 'qty' => -1]]])->getStatusCode());
        self::assertSame(422, $this->request('PUT', '/api/v1/admin/production/' . self::SAT . '/estimates', ['items' => [['productId' => 9999, 'qty' => 1]]])->getStatusCode());
    }

    public function testEmptyDay(): void
    {
        $this->login();
        $list = $this->json($this->request('GET', '/api/v1/admin/production?date=2026-12-02'));
        self::assertSame([], $list['products']);
        self::assertSame(0, $list['totals']['total']);
    }
}
