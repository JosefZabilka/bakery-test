<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Support\Database;

/**
 * Phase 5 fixture: today's orders (Fri 27 Nov 2026, clock 11:00 Prague), the workshop PIN,
 * a signed-in workshop device and a staff browser, each with its own cookie jar.
 */
abstract class Phase5TestCase extends AdminPhase4TestCase
{
    protected const TODAY = '2026-11-27';
    protected const PIN = '2580';

    protected int $jana;
    /** @var array<string, string> */
    protected array $deviceJar = [];
    /** @var array<string, string> */
    protected array $staffJar = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->jana = $this->customerRow('Jana Nováková', 'jana@example.cz', '+420601234567');
    }

    /**
     * An order for today in the real 07:00–09:00 window (so staff edits pass the window check).
     *
     * @param list<array{0: int, 1: int, 2?: int}> $items
     * @param array<string, mixed> $extra
     */
    protected function todayOrder(array $items, string $status = 'confirmed', array $extra = []): int
    {
        return $this->order($this->jana, self::TODAY, $items, $status, $extra + ['window_id' => $this->windowId(self::TODAY)]);
    }

    /** @return list<array<string, mixed>> item rows of an order, oldest first */
    protected function itemRows(int $reservationId): array
    {
        return Database::all($this->pdo, 'SELECT * FROM reservation_items WHERE reservation_id = ? ORDER BY id', [$reservationId]);
    }

    protected function itemId(int $reservationId, int $productId): int
    {
        return (int) Database::run($this->pdo, 'SELECT id FROM reservation_items WHERE reservation_id = ? AND product_id = ? ORDER BY id LIMIT 1', [$reservationId, $productId])->fetchColumn();
    }

    protected function orderStatus(int $reservationId): string
    {
        return (string) Database::run($this->pdo, 'SELECT status FROM reservations WHERE id = ?', [$reservationId])->fetchColumn();
    }

    /** Owner sets the PIN, then a fresh browser signs the device in. Ends in the staff (owner) jar. */
    protected function signInDevice(): void
    {
        $this->loginOwner();
        $this->send('PUT', '/api/v1/admin/workshop/pin', ['pin' => self::PIN], 200);
        $this->staffJar = $this->cookies;
        $this->newBrowser();
        $this->send('POST', '/api/v1/workshop/auth/pin', ['pin' => self::PIN], 200);
        $this->deviceJar = $this->cookies;
        $this->cookies = $this->staffJar;
    }

    /**
     * Runs $fn with the device's cookies (and keeps what the device's cookies became).
     *
     * @template T
     * @param callable(): T $fn
     * @return T
     */
    protected function asDevice(callable $fn): mixed
    {
        $staff = $this->cookies;
        $this->cookies = $this->deviceJar;
        try {
            return $fn();
        } finally {
            $this->deviceJar = $this->cookies;
            $this->cookies = $staff;
        }
    }

    /**
     * @param list<array<string, mixed>> $events
     * @return list<array<mixed>> results
     */
    protected function ticks(array $events): array
    {
        $results = $this->asDevice(fn(): mixed => $this->send('POST', '/api/v1/workshop/ticks', ['events' => $events], 200)['results']);
        self::assertIsArray($results);
        $out = [];
        foreach ($results as $result) {
            self::assertIsArray($result);
            $out[] = $result;
        }

        return $out;
    }

    /** @return array<string, mixed> */
    protected function ev(int $itemId, string $action, int $version = 1, ?string $id = null): array
    {
        return [
            'clientEventId' => $id ?? 'ev-' . bin2hex(random_bytes(8)),
            'itemId' => $itemId,
            'action' => $action,
            'expectedVersion' => $version,
            'clientTime' => '2026-11-27T11:00:00+01:00',
        ];
    }

    protected function setSetting(string $key, string $value): void
    {
        $this->services->settings()->set($key, $value, $this->clock->nowDb());
    }
}
