<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Pickup\PickupCalendar;
use Bakery\Support\Database;

/** Cutoff and self-cancel deadlines are Prague wall-clock times, also across DST changes. */
final class DstTest extends ShopTestCase
{
    public function testSpringForwardCutoffAndDeadlines(): void
    {
        // Sun 29 Mar 2026 clocks go 02:00 → 03:00. Pickup Mon 30 Mar.
        $this->setClockPrague('2026-03-29 17:59:59');
        $r = $this->reserve(['date' => '2026-03-30']);
        self::assertSame('2026-03-29T18:00:00+02:00', $r['cancelUntil']);
        self::assertSame('2026-03-29 16:00:00', $this->storedCancelUntil($r['number']));

        $this->setClockPrague('2026-03-29 18:00:00');
        self::assertSame('day_unavailable', $this->json($this->submit(['date' => '2026-03-30']))['error']['code']);
        self::assertSame('deadline_passed', $this->json($this->request('POST', "/api/v1/public/reservations/{$r['number']}/cancel", ['t' => $r['token']]))['error']['code']);

        // Large rule: two days before is Sat 28 Mar, still winter time.
        $this->setClockPrague('2026-03-27 12:00:00');
        $large = $this->reserve(['date' => '2026-03-30', 'items' => [['productId' => $this->roll, 'qty' => 25]]]);
        self::assertSame('2026-03-28T18:00:00+01:00', $large['cancelUntil']);
        self::assertSame('2026-03-28 17:00:00', $this->storedCancelUntil($large['number']));
    }

    public function testFallBackCutoffAndDeadlines(): void
    {
        // Sun 25 Oct 2026 clocks go 03:00 → 02:00. Pickup Mon 26 Oct.
        $this->setClockPrague('2026-10-25 17:59:59');
        $r = $this->reserve(['date' => '2026-10-26']);
        self::assertSame('2026-10-25T18:00:00+01:00', $r['cancelUntil']);
        self::assertSame('2026-10-25 17:00:00', $this->storedCancelUntil($r['number']));
        $this->setClockPrague('2026-10-25 18:00:00');
        self::assertSame('day_unavailable', $this->json($this->submit(['date' => '2026-10-26']))['error']['code']);

        $this->setClockPrague('2026-10-23 12:00:00');
        $large = $this->reserve(['date' => '2026-10-26', 'items' => [['productId' => $this->roll, 'qty' => 25]]]);
        self::assertSame('2026-10-24T18:00:00+02:00', $large['cancelUntil']);
    }

    public function testDaysListAroundTheChangeHasNoGapsOrDuplicates(): void
    {
        $this->setClockPrague('2026-10-24 23:30:00');
        $dates = array_column($this->json($this->request('GET', '/api/v1/public/days'))['days'], 'date');
        self::assertSame(['2026-10-25', '2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31'], $dates);
    }

    public function testDeadlineNeverAfterTheWindowStart(): void
    {
        $date = PickupCalendar::parseDate('2026-11-28');
        Database::run($this->pdo, "UPDATE settings SET `value` = '0' WHERE `key` = 'self_cancel_days_before'");
        Database::run($this->pdo, "UPDATE settings SET `value` = '20:00' WHERE `key` = 'self_cancel_time'");
        $until = $this->services->calendar()->cancelUntil($date, '07:00:00', 1, 10);
        self::assertSame('2026-11-28T07:00:00+01:00', $until?->setTimezone(PickupCalendar::tz())->format(DATE_ATOM));
    }

    private function storedCancelUntil(int $number): string
    {
        return (string) Database::run($this->pdo, 'SELECT cancel_until FROM reservations WHERE number = ?', [$number])->fetchColumn();
    }
}
