<?php

declare(strict_types=1);

namespace Bakery\Catalog;

use Bakery\Pickup\PickupCalendar;
use Bakery\Support\Database;

/**
 * Remaining pieces per product and day = the day's limit (one-day override, else the
 * product's default; NULL = no limit) − pieces in active reservations (web + phone).
 * A product is available on its baking days, or on a day with a one-day override.
 * Nothing is cached: under the row locks of StockGuard this is the truth.
 */
final class Stock
{
    public function __construct(private readonly \PDO $pdo) {}

    /**
     * @param list<int>|null $productIds null = all not deleted products
     * @return array<int, array{id: int, name: string, priceCzk: int, visibleOnWeb: bool, baked: bool,
     *   limit: int|null, reserved: int, remaining: int|null, override: bool}>
     */
    public function forDay(\DateTimeImmutable $date, ?array $productIds = null, ?int $excludeReservationId = null): array
    {
        if ($productIds === []) {
            return [];
        }
        $active = PickupCalendar::ACTIVE;
        $params = [$date->format('Y-m-d'), (int) $date->format('N'), $date->format('Y-m-d'), ...$active, $excludeReservationId ?? 0];
        // visible_on_web = what the website may sell: also off in an archived/deleted category (T-1193).
        $sql = 'SELECT p.id, p.name, p.price_czk, p.default_daily_limit, (' . ProductService::ON_WEB . ') AS visible_on_web,
                l.product_id IS NOT NULL AS has_override, l.daily_limit AS day_limit,
                b.product_id IS NOT NULL AS bakes, COALESCE(s.reserved, 0) AS reserved
            FROM products p
            LEFT JOIN product_day_limits l ON l.product_id = p.id AND l.date = ?
            LEFT JOIN product_baking_days b ON b.product_id = p.id AND b.weekday = ?
            LEFT JOIN (SELECT ri.product_id, SUM(ri.qty) AS reserved
                FROM reservation_items ri JOIN reservations r ON r.id = ri.reservation_id
                WHERE r.pickup_date = ? AND r.status IN (' . Database::placeholders($active) . ') AND r.id <> ?
                GROUP BY ri.product_id) s ON s.product_id = p.id
            WHERE p.deleted_at IS NULL';
        if ($productIds !== null) {
            $sql .= ' AND p.id IN (' . Database::placeholders($productIds) . ')';
            array_push($params, ...$productIds);
        }

        $out = [];
        foreach (Database::all($this->pdo, $sql, $params) as $r) {
            $override = (bool) $r['has_override'];
            $limit = $override ? $r['day_limit'] : $r['default_daily_limit'];
            $limit = $limit === null ? null : (int) $limit;
            $baked = (bool) $r['bakes'] || $override;
            $reserved = (int) $r['reserved'];
            $out[(int) $r['id']] = [
                'id' => (int) $r['id'],
                'name' => (string) $r['name'],
                'priceCzk' => (int) $r['price_czk'],
                'visibleOnWeb' => (bool) $r['visible_on_web'],
                'baked' => $baked,
                'limit' => $limit,
                'reserved' => $reserved,
                'remaining' => !$baked ? 0 : ($limit === null ? null : max(0, $limit - $reserved)),
                'override' => $override,
            ];
        }

        return $out;
    }
}
