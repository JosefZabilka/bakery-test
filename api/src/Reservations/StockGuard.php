<?php

declare(strict_types=1);

namespace Bakery\Reservations;

use Bakery\Catalog\Stock;
use Bakery\Pickup\PickupCalendar;
use Bakery\Support\Database;

/**
 * Checks a cart against the day's stock and the window's capacity.
 * With $lock (inside a transaction) it first locks the product rows (ascending id) and
 * then the window row, so parallel submits for the same products/window run one after
 * another and none can oversell. Every writer that changes reserved pieces locks in
 * this order (products, then windows), which keeps deadlocks out.
 */
final class StockGuard
{
    public function __construct(
        private readonly \PDO $pdo,
        private readonly Stock $stock,
        private readonly PickupCalendar $calendar,
    ) {}

    /**
     * @param list<array{productId: int, qty: int}> $items
     * @param list<int> $alsoLockProducts products of the order before an edit
     * @param list<int> $alsoLockWindows windows of the order before an edit
     */
    public function check(
        \DateTimeImmutable $date,
        array $items,
        ?int $windowId,
        bool $webOnly,
        ?int $excludeReservationId = null,
        bool $lock = false,
        array $alsoLockProducts = [],
        array $alsoLockWindows = [],
    ): CartCheck {
        $ids = array_column($items, 'productId');
        if ($lock) {
            $lockIds = array_values(array_unique(array_merge($ids, $alsoLockProducts)));
            sort($lockIds);
            if ($lockIds !== []) {
                Database::run($this->pdo, 'SELECT id FROM products WHERE id IN (' . Database::placeholders($lockIds) . ') ORDER BY id FOR UPDATE', $lockIds);
            }
            $lockWindows = array_values(array_unique(array_filter(array_merge([$windowId], $alsoLockWindows), static fn($w): bool => $w !== null)));
            sort($lockWindows);
            if ($lockWindows !== []) {
                Database::run($this->pdo, 'SELECT id FROM pickup_windows WHERE id IN (' . Database::placeholders($lockWindows) . ') ORDER BY id FOR UPDATE', $lockWindows);
            }
        }

        $stock = $this->stock->forDay($date, $ids, $excludeReservationId);
        $lines = [];
        foreach ($items as $item) {
            $p = $stock[$item['productId']] ?? null;
            $requested = $item['qty'];
            if ($p === null || ($webOnly && !$p['visibleOnWeb'])) {
                $lines[] = ['productId' => $item['productId'], 'name' => $p['name'] ?? null, 'unitPriceCzk' => $p['priceCzk'] ?? 0,
                    'requested' => $requested, 'qty' => 0, 'remaining' => 0, 'issue' => 'unavailable'];
                continue;
            }
            $remaining = $p['remaining'];
            $qty = $remaining === null ? $requested : min($requested, $remaining);
            $issue = null;
            if (!$p['baked']) {
                $issue = 'not_baked';
            } elseif ($qty === 0) {
                $issue = 'sold_out';
            } elseif ($qty < $requested) {
                $issue = 'reduced';
            }
            $lines[] = ['productId' => $p['id'], 'name' => $p['name'], 'unitPriceCzk' => $p['priceCzk'],
                'requested' => $requested, 'qty' => $qty, 'remaining' => $remaining, 'issue' => $issue];
        }

        $window = null;
        if ($windowId !== null) {
            foreach ($this->calendar->windows($date, $excludeReservationId) as $w) {
                if ($w['id'] === $windowId) {
                    $window = $w;
                }
            }
        }

        return new CartCheck($lines, $windowId, $window);
    }
}
