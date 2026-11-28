<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Support\Database;

/**
 * Order statuses of phase 5 seen from the admin and the website: Nevyzvednutá (Q17,
 * cancel_source no_show), Připravená by hand, Vydat from Připravená, the website's view of
 * Ve výrobě / Připravená, and the Výroba day list (walk-in average, large, progress).
 */
final class Phase5StatusTest extends Phase5TestCase
{
    public function testNoShowAfterTheWindowFreesStockAndCountsInStats(): void
    {
        $missed = $this->todayOrder([[$this->vanocka, 3]]);                                                     // 07:00–09:00, over at 11:00
        $later = $this->todayOrder([[$this->roll, 2]], 'confirmed', ['window_start' => '11:00:00', 'window_end' => '13:00:00']);
        $this->loginOwner();

        self::assertSame('window_not_over', $this->send('POST', "/api/v1/admin/reservations/{$later}/no-show", null, 409)['error']['code']);
        $before = $this->reservedFor($this->vanocka);
        $r = $this->send('POST', "/api/v1/admin/reservations/{$missed}/no-show", null, 200)['reservation'];
        self::assertSame(['cancelled', 'no_show', 'no_show'], [$r['status'], $r['cancelSource'], $r['displayStatus']]);
        self::assertSame($before - 3, $this->reservedFor($this->vanocka), 'the pieces are free again');
        self::assertCount(0, $this->outbox(), 'no e-mail for a no-show');
        // Repeated tap: no change.
        $this->send('POST', "/api/v1/admin/reservations/{$missed}/no-show", null, 200);
        self::assertSame(1, $this->countRows("SELECT COUNT(*) FROM reservation_status_history WHERE action = 'no_show'"));

        $list = $this->getJson('/api/v1/admin/reservations?date=' . self::TODAY . '&status=no_show');
        self::assertSame([$missed], array_column($list['reservations'], 'id'));
        self::assertSame([1, 0, 1], [$list['counts']['no_show'], $list['counts']['cancelled'], $list['counts']['confirmed']]);
        self::assertSame([], $this->getJson('/api/v1/admin/reservations?date=' . self::TODAY . '&status=cancelled')['reservations']);

        $stats = $this->getJson('/api/v1/admin/stats/summary?from=' . self::TODAY . '&to=' . self::TODAY);
        self::assertSame(1, $stats['cancellations']['byReason']['no_show']);

        // Undo brings it back as it was (the day is over: no stock check, no e-mail).
        $back = $this->send('POST', "/api/v1/admin/reservations/{$missed}/undo", null, 200)['reservation'];
        self::assertSame(['confirmed', null], [$back['status'], $back['cancelSource']]);
        self::assertCount(0, $this->outbox());
    }

    public function testReadyByHandSendsE04AndTicksDontRevertIt(): void
    {
        $order = $this->todayOrder([[$this->roll, 10], [$this->bread, 1]]);
        $this->signInDevice();
        $this->ticks([$this->ev($this->itemId($order, $this->roll), 'packed')]);

        $r = $this->send('POST', "/api/v1/admin/reservations/{$order}/ready", null, 200)['reservation'];
        self::assertSame('ready', $r['status']);
        self::assertCount(1, $this->outbox('E04'));
        // The owner's override sticks while the tablet changes items.
        $this->ticks([$this->ev($this->itemId($order, $this->roll), 'undo')]);
        self::assertSame('ready', $this->orderStatus($order));

        // Undo of «Připravená» withdraws the held E04.
        $back = $this->send('POST', "/api/v1/admin/reservations/{$order}/undo", null, 200)['reservation'];
        self::assertSame('in_production', $back['status']);
        self::assertSame('cancelled', $this->outbox('E04')[0]['status']);

        // Vydat works from Ve výrobě / Připravená; cancelling withdraws a held E04 too.
        $this->send('POST', "/api/v1/admin/reservations/{$order}/ready", null, 200);
        $this->send('POST', "/api/v1/admin/reservations/{$order}/hand-over", null, 200);
        self::assertSame('picked_up', $this->orderStatus($order));
        $other = $this->todayOrder([[$this->roll, 1]]);
        $this->send('POST', "/api/v1/admin/reservations/{$other}/ready", null, 200);
        $this->send('POST', "/api/v1/admin/reservations/{$other}/cancel", ['reason' => 'Omyl'], 200);
        // Picked up or cancelled within the hold: the «ready» e-mail would only confuse, it is withdrawn.
        self::assertSame(['cancelled', 'cancelled', 'cancelled'], array_column($this->outbox('E04'), 'status'));
    }

    public function testWebsiteKeepsKnownStatusesAndCustomerCannotCancelWhileBaking(): void
    {
        $reservation = $this->reserve(['items' => [['productId' => $this->roll, 'qty' => 3]]]);
        $id = (int) Database::run($this->pdo, 'SELECT id FROM reservations WHERE number = ?', [$reservation['number']])->fetchColumn();
        $this->signInDevice();
        $this->ticks([$this->ev($this->itemId($id, $this->roll), 'baked')]);
        self::assertSame('in_production', $this->orderStatus($id));

        $this->newBrowser();
        $page = $this->getJson('/api/v1/public/reservations/' . $reservation['number'] . '?t=' . rawurlencode((string) $reservation['token']))['reservation'];
        self::assertSame(['confirmed', 'in_production', 'deadline_passed'], [$page['status'], $page['stage'], $page['cancelState']]);
        $refused = $this->send('POST', '/api/v1/public/reservations/' . $reservation['number'] . '/cancel', ['t' => $reservation['token']], 409)['error'];
        self::assertSame('deadline_passed', $refused['code']);
        self::assertSame('in_production', $this->orderStatus($id));
    }

    public function testDayListShowsLargeWalkInAverageAndProgress(): void
    {
        $big = $this->todayOrder([[$this->roll, 25]]);
        $this->todayOrder([[$this->roll, 5], [$this->bread, 1]]);
        // Saved walk-in estimates of the last 4 Fridays: rolls 30, 40, (none), 50 → 40.
        foreach (['2026-11-20' => 30, '2026-11-13' => 40, '2026-10-30' => 50, '2026-10-23' => 999] as $date => $qty) {
            Database::run($this->pdo, 'INSERT INTO production_estimates (date, product_id, qty, updated_at) VALUES (?, ?, ?, UTC_TIMESTAMP())', [$date, $this->roll, $qty]);
        }
        $this->signInDevice();
        $this->ticks([$this->ev($this->itemId($big, $this->roll), 'packed')]);

        $day = $this->getJson('/api/v1/admin/production?date=' . self::TODAY);
        $roll = array_column($day['products'], null, 'productId')[$this->roll];
        self::assertSame(
            ['reserved' => 30, 'large' => 25, 'regular' => 5, 'estimate' => 40, 'estimateSource' => 'average', 'average' => 40, 'total' => 70, 'baked' => 25, 'packed' => 25],
            array_intersect_key($roll, array_flip(['reserved', 'large', 'regular', 'estimate', 'estimateSource', 'average', 'total', 'baked', 'packed'])),
        );
        self::assertSame([true, false], array_column($roll['orders'], 'large'));
        self::assertSame(['packed'], array_column($roll['orders'][0]['items'], 'status'));

        // A saved value for the day wins over the average.
        $saved = $this->send('PUT', '/api/v1/admin/production/' . self::TODAY . '/estimates', ['items' => [['productId' => $this->roll, 'qty' => 12]]], 200);
        $roll = array_column($saved['products'], null, 'productId')[$this->roll];
        self::assertSame(['manual', 12, 40, 42], [$roll['estimateSource'], $roll['estimate'], $roll['average'], $roll['total']]);
        $bread = array_column($saved['products'], null, 'productId')[$this->bread];
        self::assertSame(['none', 0, null], [$bread['estimateSource'], $bread['estimate'], $bread['average']]);
    }

    /** Pieces held by active orders today (what stock is computed from). */
    private function reservedFor(int $productId): int
    {
        return (int) Database::run(
            $this->pdo,
            'SELECT COALESCE(SUM(ri.qty), 0) FROM reservation_items ri JOIN reservations r ON r.id = ri.reservation_id
            WHERE ri.product_id = ? AND r.pickup_date = ? AND r.status IN (' . Database::placeholders(\Bakery\Pickup\PickupCalendar::ACTIVE) . ')',
            [$productId, self::TODAY, ...\Bakery\Pickup\PickupCalendar::ACTIVE]
        )->fetchColumn();
    }
}
