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
        self::assertSame(['reserved' => 22, 'web' => 18, 'phone' => 4, 'large' => 0, 'estimate' => 45, 'total' => 67, 'baked' => 0, 'packed' => 0, 'estimateBaked' => 0, 'storeSold' => 0, 'orders' => 3], $list['totals']);

        // Cross-check against the reservations themselves.
        $fromReservations = (int) Database::run($this->pdo, "SELECT SUM(ri.qty) FROM reservation_items ri JOIN reservations r ON r.id = ri.reservation_id
            WHERE r.pickup_date = ? AND r.status IN ('new', 'confirmed', 'picked_up')", [self::SAT])->fetchColumn();
        self::assertSame($fromReservations, $list['totals']['reserved']);

        // qty 0 is the day's own value, qty null removes it (back to the average); bad input is rejected.
        $this->request('PUT', '/api/v1/admin/production/' . self::SAT . '/estimates', ['items' => [['productId' => $this->hidden, 'qty' => 0]]]);
        self::assertSame(40, $this->json($this->request('GET', '/api/v1/admin/production?date=' . self::SAT))['totals']['estimate']);
        self::assertSame(0, (int) Database::run($this->pdo, 'SELECT qty FROM production_estimates WHERE date = ? AND product_id = ?', [self::SAT, $this->hidden])->fetchColumn());
        $this->request('PUT', '/api/v1/admin/production/' . self::SAT . '/estimates', ['items' => [['productId' => $this->hidden, 'qty' => null]]]);
        self::assertSame(0, $this->countRows('SELECT COUNT(*) FROM production_estimates WHERE date = \'' . self::SAT . '\' AND product_id = ' . $this->hidden));
        self::assertSame(422, $this->request('PUT', '/api/v1/admin/production/' . self::SAT . '/estimates', ['items' => [['productId' => $this->roll, 'qty' => -1]]])->getStatusCode());
        self::assertSame(422, $this->request('PUT', '/api/v1/admin/production/' . self::SAT . '/estimates', ['items' => [['productId' => 9999, 'qty' => 1]]])->getStatusCode());
    }

    public function testManualZeroWinsOverTheAverageAndNullGoesBackToIt(): void
    {
        $this->login();
        // Saturday 21 Nov had 30 rolls for the shop → the average for Saturday 28 Nov is 30.
        Database::run($this->pdo, 'INSERT INTO production_estimates (date, product_id, qty, updated_at) VALUES (?, ?, 30, NOW())', ['2026-11-21', $this->roll]);
        $row = fn(): array => array_column($this->json($this->request('GET', '/api/v1/admin/production?date=' . self::SAT))['products'], null, 'productId')[$this->roll];
        self::assertSame(['estimate' => 30, 'estimateSource' => 'average'], array_intersect_key($row(), ['estimate' => 0, 'estimateSource' => 0]));
        $this->request('PUT', '/api/v1/admin/production/' . self::SAT . '/estimates', ['items' => [['productId' => $this->roll, 'qty' => 0]]]);
        self::assertSame(['estimate' => 0, 'estimateSource' => 'manual'], array_intersect_key($row(), ['estimate' => 0, 'estimateSource' => 0]));
        $this->request('PUT', '/api/v1/admin/production/' . self::SAT . '/estimates', ['items' => [['productId' => $this->roll, 'qty' => null]]]);
        self::assertSame(['estimate' => 30, 'estimateSource' => 'average'], array_intersect_key($row(), ['estimate' => 0, 'estimateSource' => 0]));
    }

    public function testShopEstimateCanBeTickedAsBaked(): void
    {
        $this->login();
        $this->request('PUT', '/api/v1/admin/production/' . self::SAT . '/estimates', ['items' => [['productId' => $this->roll, 'qty' => 40]]]);
        $url = '/api/v1/admin/production/' . self::SAT . "/estimates/{$this->roll}/baked";

        $day = $this->json($this->request('PUT', $url, ['baked' => true]));
        $rows = array_column($day['products'], null, 'productId');
        self::assertTrue($rows[$this->roll]['estimateBaked']);
        self::assertSame(40, $day['totals']['estimateBaked']);
        // Ticking twice changes nothing; it is per day.
        self::assertSame(200, $this->request('PUT', $url, ['baked' => true])->getStatusCode());
        self::assertSame(1, $this->countRows('SELECT COUNT(*) FROM production_estimate_bakes'));
        $other = array_column($this->json($this->request('GET', '/api/v1/admin/production?date=2026-12-05'))['products'], null, 'productId');
        self::assertFalse(($other[$this->roll] ?? ['estimateBaked' => false])['estimateBaked']);

        $day = $this->json($this->request('PUT', $url, ['baked' => false]));
        self::assertSame(0, $day['totals']['estimateBaked']);
        self::assertSame(422, $this->request('PUT', $url, ['baked' => 'ano'])->getStatusCode());
        self::assertSame(404, $this->request('PUT', '/api/v1/admin/production/' . self::SAT . '/estimates/99999/baked', ['baked' => true])->getStatusCode());
    }

    public function testEmptyDay(): void
    {
        $this->login();
        $list = $this->json($this->request('GET', '/api/v1/admin/production?date=2026-12-02'));
        self::assertSame([], $list['products']);
        self::assertSame(0, $list['totals']['total']);
    }
}
