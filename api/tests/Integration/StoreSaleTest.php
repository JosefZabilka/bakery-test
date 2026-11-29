<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\StoreSales\StoreSaleService;
use Bakery\Support\Database;
use Psr\Http\Message\ResponseInterface;

/**
 * Prodej na prodejně (T-1104): walk-in sales are orders with source store, counted in the
 * daily limits and the store estimate of Výroba. Clock: Fri 27 Nov 2026 11:00 Prague.
 */
final class StoreSaleTest extends ShopTestCase
{
    private const TODAY = '2026-11-27';

    protected function setUp(): void
    {
        parent::setUp();
        $this->login();
    }

    /**
     * @param list<array{0: int, 1: int}> $lines product id, qty
     * @param list<array{0: int, 1: int}> $over
     */
    private function sell(array $lines, array $over = [], ?string $key = null): ResponseInterface
    {
        $body = ['items' => array_map(static fn(array $l): array => ['productId' => $l[0], 'qty' => $l[1]], $lines)];
        if ($over !== []) {
            $body['overLimit'] = array_map(static fn(array $l): array => ['productId' => $l[0], 'qty' => $l[1]], $over);
        }

        return $this->request('POST', '/api/v1/admin/store-sales', $body, $key === null ? [] : ['Idempotency-Key' => $key]);
    }

    /**
     * @param list<array{0: int, 1: int}> $lines
     * @return array<string, mixed>
     */
    private function sold(array $lines): array
    {
        $response = $this->sell($lines);
        self::assertSame(201, $response->getStatusCode(), (string) $response->getBody());

        return $this->json($response)['sale'];
    }

    private function left(int $productId, string $date = self::TODAY): ?int
    {
        return $this->services->stock()->forDay(new \DateTimeImmutable($date, new \DateTimeZone('Europe/Prague')), [$productId])[$productId]['remaining'];
    }

    public function testSaleIsSavedAsSoldStoreOrderAndCountsAgainstTheDailyLimit(): void
    {
        $sale = $this->sold([[$this->bread, 3], [$this->roll, 6]]);

        self::assertSame('sold', $sale['status']);
        self::assertSame('11:00', $sale['time']);
        self::assertSame(9, $sale['pieces']);
        self::assertSame(3 * 89 + 6 * 5, $sale['totalCzk']);
        self::assertSame(['name' => 'Test M.', 'female' => false], $sale['createdBy']);
        $row = Database::run($this->pdo, 'SELECT * FROM reservations WHERE id = ?', [$sale['id']])->fetch();
        self::assertSame(['store', 'picked_up', null, null, self::TODAY, '11:00:00'], [$row['channel'], $row['status'], $row['customer_id'], $row['window_id'], $row['pickup_date'], $row['window_start']]);
        self::assertSame($sale['id'] + 2400, (int) $row['number']);
        self::assertSame(2, $this->left($this->bread));

        $overview = $this->json($this->request('GET', '/api/v1/admin/store-sales'));
        $products = array_column($overview['products'], null, 'id');
        self::assertSame(['limit' => 5, 'used' => 3, 'remaining' => 2], array_intersect_key($products[$this->bread], ['limit' => 0, 'used' => 0, 'remaining' => 0]));
        // Vánočka is baked on Fridays; every product today is listed, with its category.
        self::assertArrayHasKey($this->vanocka, $products);
        self::assertSame(['chleb', 'pecivo', 'vanocka'], array_column($overview['categories'], 'slug'));
        self::assertSame(1, $overview['today']['count']);
        self::assertSame(297, $overview['today']['totalCzk']);
        self::assertSame($sale['id'], $overview['today']['recent'][0]['id']);

        // The web sees the same limit: 2 left, a third bread is cut down.
        self::assertSame(422, $this->request('POST', '/api/v1/admin/store-sales', ['items' => []])->getStatusCode());
    }

    public function testLimitReachedIsRefusedUntilStaffSellOverTheLimitWhichRaisesIt(): void
    {
        $first = $this->sold([[$this->bread, 4]]);

        $refused = $this->sell([[$this->bread, 3]]);
        self::assertSame(409, $refused->getStatusCode());
        $error = $this->json($refused)['error'];
        self::assertSame('limit_reached', $error['code']);
        self::assertSame(['productId' => $this->bread, 'remaining' => 1, 'requested' => 3], array_intersect_key($error, ['productId' => 0, 'remaining' => 0, 'requested' => 0]));
        self::assertSame(1, $this->left($this->bread), 'nothing was taken from the limit');
        self::assertSame(1, $this->countRows("SELECT COUNT(*) FROM reservations WHERE channel = 'store'"));

        // Not enough confirmed over the limit: still refused.
        self::assertSame(409, $this->sell([[$this->bread, 3]], [[$this->bread, 1]])->getStatusCode());

        $over = $this->sell([[$this->bread, 3]], [[$this->bread, 2]]);
        self::assertSame(201, $over->getStatusCode(), (string) $over->getBody());
        $sale = $this->json($over)['sale'];
        self::assertSame([(string) $this->bread => 2], $sale['limitRaised']);
        self::assertSame(7, (int) Database::run($this->pdo, 'SELECT daily_limit FROM product_day_limits WHERE product_id = ? AND date = ?', [$this->bread, self::TODAY])->fetchColumn());
        self::assertSame(0, $this->left($this->bread), 'used = limit: the web stays sold out');
        $note = Database::run($this->pdo, "SELECT after_json FROM audit_log WHERE action = 'product.day_limit' ORDER BY id DESC LIMIT 1")->fetchColumn();
        self::assertStringContainsString('Limit zvýšen prodejem na prodejně, +2 ks', json_decode((string) $note, true)['note']);

        // Voiding the sale gives the pieces back and takes the raise back.
        $voided = $this->request('POST', "/api/v1/admin/store-sales/{$sale['id']}/void");
        self::assertSame(200, $voided->getStatusCode(), (string) $voided->getBody());
        self::assertSame('cancelled', $this->json($voided)['sale']['status']);
        self::assertSame(5, (int) Database::run($this->pdo, 'SELECT daily_limit FROM product_day_limits WHERE product_id = ? AND date = ?', [$this->bread, self::TODAY])->fetchColumn());
        self::assertSame(1, $this->left($this->bread));
        // Voiding twice changes nothing.
        self::assertSame(200, $this->request('POST', "/api/v1/admin/store-sales/{$sale['id']}/void")->getStatusCode());
        self::assertSame(5, (int) Database::run($this->pdo, 'SELECT daily_limit FROM product_day_limits WHERE product_id = ? AND date = ?', [$this->bread, self::TODAY])->fetchColumn());

        $this->request('POST', "/api/v1/admin/store-sales/{$first['id']}/void");
        self::assertSame(5, $this->left($this->bread));
    }

    public function testProductNotBakedTodayIsRefused(): void
    {
        $saturdayOnly = $this->product(1, 'Sobotní bochník', 70, null, [6]);
        $response = $this->sell([[$saturdayOnly, 1]]);
        self::assertSame(409, $response->getStatusCode());
        self::assertSame('unavailable', $this->json($response)['error']['code']);
        self::assertNotContains($saturdayOnly, array_column($this->json($this->request('GET', '/api/v1/admin/store-sales'))['products'], 'id'));
    }

    public function testDoubleTapWithTheSameKeySavesOnce(): void
    {
        $a = $this->sell([[$this->roll, 2]], [], 'sale-key-0001');
        $b = $this->sell([[$this->roll, 2]], [], 'sale-key-0001');
        self::assertSame(201, $a->getStatusCode());
        self::assertSame(201, $b->getStatusCode());
        self::assertSame($this->json($a)['sale']['number'], $this->json($b)['sale']['number']);
        self::assertSame(1, $this->countRows("SELECT COUNT(*) FROM reservations WHERE channel = 'store'"));
    }

    public function testEditReplacesTheLinesAndReservationStepsDoNotApply(): void
    {
        $sale = $this->sold([[$this->bread, 5]]);
        // The sale's own pieces don't block its edit.
        $edited = $this->request('PUT', "/api/v1/admin/store-sales/{$sale['id']}", ['items' => [['productId' => $this->bread, 'qty' => 4], ['productId' => $this->roll, 'qty' => 2]]]);
        self::assertSame(200, $edited->getStatusCode(), (string) $edited->getBody());
        self::assertSame(['pieces' => 6, 'totalCzk' => 4 * 89 + 10], array_intersect_key($this->json($edited)['sale'], ['pieces' => 0, 'totalCzk' => 0]));
        self::assertSame(1, $this->left($this->bread));
        self::assertSame(409, $this->request('PUT', "/api/v1/admin/store-sales/{$sale['id']}", ['items' => [['productId' => $this->bread, 'qty' => 6]]])->getStatusCode());

        foreach (['confirm', 'undo', 'cancel', 'no-show'] as $action) {
            $response = $this->request('POST', "/api/v1/admin/reservations/{$sale['id']}/{$action}");
            self::assertSame(409, $response->getStatusCode(), $action);
            self::assertSame('store_sale', $this->json($response)['error']['code']);
        }
        self::assertSame(409, $this->request('PATCH', "/api/v1/admin/reservations/{$sale['id']}", ['note' => 'x'])->getStatusCode());

        $this->request('POST', "/api/v1/admin/store-sales/{$sale['id']}/void");
        self::assertSame(409, $this->request('PUT', "/api/v1/admin/store-sales/{$sale['id']}", ['items' => [['productId' => $this->roll, 'qty' => 1]]])->getStatusCode());
        // A normal reservation is not a store sale.
        $id = $this->countRows('SELECT MAX(id) FROM reservations') + 0;
        self::assertSame(404, $this->request('POST', '/api/v1/admin/store-sales/' . ($id + 99) . '/void')->getStatusCode());
    }

    public function testReservationListShowsStoreSalesAsSoldWithSourceCounts(): void
    {
        $sale = $this->sold([[$this->roll, 3]]);
        $this->request('POST', '/api/v1/admin/reservations', [
            'date' => self::TODAY, 'windowId' => $this->windowId(self::TODAY, '09:00'), 'items' => [['productId' => $this->roll, 'qty' => 1]],
            'customer' => ['name' => 'Karel', 'phone' => '777111222'],
        ]);

        $list = $this->json($this->request('GET', '/api/v1/admin/reservations?date=' . self::TODAY));
        $rows = array_column($list['reservations'], null, 'id');
        $row = $rows[$sale['id']];
        self::assertEquals(['channel' => 'store', 'status' => 'picked_up', 'displayStatus' => 'sold', 'large' => false], array_intersect_key($row, ['channel' => 0, 'status' => 0, 'displayStatus' => 0, 'large' => 0]));
        self::assertNull($row['customer']['id']);
        self::assertSame('Prodej na prodejně', $row['customer']['name']);
        self::assertSame(['name' => 'Test M.', 'female' => false], $row['createdBy']);
        self::assertSame(['web' => 0, 'phone' => 1, 'store' => 1], $list['sources']);
        self::assertSame(1, $list['counts']['sold']);
        self::assertSame(0, $list['counts']['picked_up']);

        self::assertSame([$sale['id']], array_column($this->json($this->request('GET', '/api/v1/admin/reservations?date=' . self::TODAY . '&status=sold'))['reservations'], 'id'));
        self::assertSame([], $this->json($this->request('GET', '/api/v1/admin/reservations?date=' . self::TODAY . '&status=picked_up'))['reservations']);
        self::assertSame(['name' => 'Test M.', 'female' => false], $this->json($this->request('GET', "/api/v1/admin/reservations/{$sale['id']}"))['reservation']['createdBy']);
        // Not on the workshop's order list (done at the counter).
        self::assertNotContains($sale['id'], array_column($this->services->production()->workshopOrders(new \DateTimeImmutable(self::TODAY), 'all')['orders'], 'id'));
    }

    public function testEveningBakeSumUsesRealStoreSalesOfTheLastFourSameWeekdays(): void
    {
        // Saturdays 21 and 14 Nov had walk-in sales; 7 Nov and 31 Oct had none (closed): average over 2 days.
        $this->setClockPrague('2026-11-21 09:30');
        $this->login();
        $this->sold([[$this->roll, 10]]);
        $this->setClockPrague('2026-11-14 09:30');
        $this->login();
        $this->sold([[$this->roll, 15], [$this->bread, 2]]);
        $this->sold([[$this->roll, 5]]);
        $voided = $this->sold([[$this->roll, 50]]);
        $this->request('POST', "/api/v1/admin/store-sales/{$voided['id']}/void");
        $this->setClockPrague('2026-11-27 11:00');
        $this->login();

        $this->reserve(['items' => [['productId' => $this->roll, 'qty' => 3], ['productId' => $this->bread, 'qty' => 2]]]);
        $this->request('POST', '/api/v1/admin/reservations', [
            'date' => self::SAT, 'windowId' => $this->windowId(self::SAT), 'items' => [['productId' => $this->roll, 'qty' => 4]],
            'customer' => ['name' => 'Karel', 'phone' => '777111222'],
        ]);

        $day = $this->json($this->request('GET', '/api/v1/admin/production?date=' . self::SAT));
        $rows = array_column($day['products'], null, 'productId');
        self::assertSame(['2026-11-21', '2026-11-14'], $day['storeDays']);
        $pick = static fn(array $r): array => array_intersect_key($r, array_flip(['web', 'phone', 'reserved', 'estimate', 'estimateSource', 'total', 'limit', 'limitFree']));
        // Rolls: (10 + 20) / 2 = 15; no limit.
        self::assertSame(['reserved' => 7, 'web' => 3, 'phone' => 4, 'estimate' => 15, 'estimateSource' => 'sales', 'total' => 22, 'limit' => null, 'limitFree' => null], $pick($rows[$this->roll]));
        self::assertSame([['date' => '2026-11-21', 'qty' => 10], ['date' => '2026-11-14', 'qty' => 20]], $rows[$this->roll]['storeHistory']);
        // Bread: (0 + 2) / 2 = 1 → 2 reserved + 1 = 3 of limit 5.
        self::assertSame(['reserved' => 2, 'web' => 2, 'phone' => 0, 'estimate' => 1, 'estimateSource' => 'sales', 'total' => 3, 'limit' => 5, 'limitFree' => 2], $pick($rows[$this->bread]));
        self::assertSame(['web' => 5, 'phone' => 4, 'estimate' => 16, 'total' => 25], array_intersect_key($day['totals'], ['web' => 0, 'phone' => 0, 'estimate' => 0, 'total' => 0]));

        // A day's own estimate still wins.
        $this->request('PUT', '/api/v1/admin/production/' . self::SAT . '/estimates', ['items' => [['productId' => $this->roll, 'qty' => 40]]]);
        $rows = array_column($this->json($this->request('GET', '/api/v1/admin/production?date=' . self::SAT))['products'], null, 'productId');
        self::assertSame(['estimate' => 40, 'estimateSource' => 'manual'], array_intersect_key($rows[$this->roll], ['estimate' => 0, 'estimateSource' => 0]));

        // On the day itself, walk-in sales show as sold but are not added to «reserved».
        $this->setClockPrague('2026-11-28 10:00');
        $this->login();
        $this->sold([[$this->roll, 6]]);
        $rows = array_column($this->json($this->request('GET', '/api/v1/admin/production?date=' . self::SAT))['products'], null, 'productId');
        self::assertSame(['reserved' => 7, 'storeSold' => 6, 'total' => 47], array_intersect_key($rows[$this->roll], ['reserved' => 0, 'storeSold' => 0, 'total' => 0]));
    }

    public function testBakerCannotSell(): void
    {
        $this->createStaff('pekar@test.cz', 'heslo-pekare-123', 'pekar');
        $this->request('POST', '/api/v1/admin/auth/logout');
        $this->cookies = [];
        $this->login('pekar@test.cz', 'heslo-pekare-123');
        self::assertSame(403, $this->request('GET', '/api/v1/admin/store-sales')->getStatusCode());
        self::assertSame(403, $this->sell([[$this->roll, 1]])->getStatusCode());
    }

    public function testStaffLabel(): void
    {
        self::assertSame(['name' => 'Marie D.', 'female' => true], StoreSaleService::staffLabel('Marie Dvořáková'));
        self::assertSame(['name' => 'Petr K.', 'female' => false], StoreSaleService::staffLabel('Petr Kolář'));
        self::assertSame(['name' => 'Jana', 'female' => true], StoreSaleService::staffLabel(' Jana '));
        self::assertSame(['name' => 'Lucie', 'female' => true], StoreSaleService::staffLabel('Lucie'));
        self::assertSame(['name' => 'Tomáš', 'female' => false], StoreSaleService::staffLabel('Tomáš'));
        self::assertNull(StoreSaleService::staffLabel(''));
    }
}
