<?php

declare(strict_types=1);

namespace Bakery\Production;

use Bakery\Audit\AuditLog;
use Bakery\Auth\StaffSession;
use Bakery\Http\ApiError;
use Bakery\Pickup\PickupCalendar;
use Bakery\Support\Clock;
use Bakery\Support\Database;

/**
 * Výroba – denní list (P01, P03–P05): per product the sum of active reservations of the
 * day (web + phone, incl. already picked up), the manual walk-in estimate and the total
 * to bake, expandable to the orders behind it.
 */
final class ProductionService
{
    public function __construct(private readonly \PDO $pdo, private readonly Clock $clock, private readonly AuditLog $audit) {}

    /** @return array<string, mixed> */
    public function day(\DateTimeImmutable $date): array
    {
        $ymd = $date->format('Y-m-d');
        $orders = Database::all($this->pdo, 'SELECT ri.product_id, ri.qty, r.id, r.number, r.customer_name, r.status, r.channel,
                r.window_start, r.window_end
            FROM reservation_items ri JOIN reservations r ON r.id = ri.reservation_id
            WHERE r.pickup_date = ? AND r.status IN (' . Database::placeholders(PickupCalendar::ACTIVE) . ')
            ORDER BY r.window_start, r.number', [$ymd, ...PickupCalendar::ACTIVE]);
        $estimates = Database::run($this->pdo, 'SELECT product_id, qty FROM production_estimates WHERE date = ?', [$ymd])->fetchAll(\PDO::FETCH_KEY_PAIR);

        $byProduct = [];
        foreach ($orders as $o) {
            $byProduct[(int) $o['product_id']][] = [
                'reservationId' => (int) $o['id'],
                'number' => (int) $o['number'],
                'customerName' => $o['customer_name'],
                'status' => $o['status'],
                'channel' => $o['channel'],
                'window' => ['start' => substr((string) $o['window_start'], 0, 5), 'end' => substr((string) $o['window_end'], 0, 5)],
                'qty' => (int) $o['qty'],
            ];
        }
        $ids = array_values(array_unique([...array_keys($byProduct), ...array_map('intval', array_keys($estimates))]));
        $products = $ids === [] ? [] : Database::all($this->pdo, 'SELECT p.id, p.name, p.deleted_at, c.slug, c.name AS category_name, c.sort
            FROM products p JOIN product_categories c ON c.id = p.category_id WHERE p.id IN (' . Database::placeholders($ids) . ')
            ORDER BY c.sort, p.sort, p.name', $ids);

        $rows = [];
        $totals = ['reserved' => 0, 'estimate' => 0, 'total' => 0];
        foreach ($products as $p) {
            $id = (int) $p['id'];
            $reserved = array_sum(array_column($byProduct[$id] ?? [], 'qty'));
            $estimate = (int) ($estimates[$id] ?? 0);
            $rows[] = [
                'productId' => $id,
                'name' => $p['name'],
                'category' => ['slug' => $p['slug'], 'name' => $p['category_name']],
                'reserved' => $reserved,
                'estimate' => $estimate,
                'total' => $reserved + $estimate,
                'orders' => $byProduct[$id] ?? [],
            ];
            $totals['reserved'] += $reserved;
            $totals['estimate'] += $estimate;
            $totals['total'] += $reserved + $estimate;
        }

        return [
            'date' => $ymd,
            'products' => $rows,
            'totals' => $totals + ['orders' => count(array_unique(array_column($orders, 'id')))],
        ];
    }

    /**
     * PUT /admin/production/{date}/estimates {items: [{productId, qty}]} (qty 0 removes it).
     *
     * @param array<string, mixed> $body
     * @return array<string, mixed>
     */
    public function saveEstimates(\DateTimeImmutable $date, array $body, StaffSession $staff, string $ip): array
    {
        $items = $body['items'] ?? null;
        if (!is_array($items) || !array_is_list($items) || count($items) > 200) {
            throw ApiError::validation(['items' => 'Neplatný seznam odhadů.']);
        }
        $clean = [];
        foreach ($items as $i => $item) {
            $id = is_array($item) ? ($item['productId'] ?? null) : null;
            $qty = is_array($item) ? ($item['qty'] ?? null) : null;
            if (!is_int($id) || $id <= 0 || !is_int($qty) || $qty < 0 || $qty > 9999) {
                throw ApiError::validation(["items.{$i}" => 'Odhad musí být celé číslo 0 až 9999.']);
            }
            $clean[$id] = $qty;
        }
        if ($clean !== []) {
            $ids = array_keys($clean);
            $known = Database::run($this->pdo, 'SELECT COUNT(*) FROM products WHERE id IN (' . Database::placeholders($ids) . ')', $ids)->fetchColumn();
            if ((int) $known !== count($ids)) {
                throw ApiError::validation(['items' => 'Neznámý produkt.']);
            }
        }
        $ymd = $date->format('Y-m-d');
        Database::transaction($this->pdo, function () use ($clean, $ymd, $staff, $ip): void {
            $before = Database::run($this->pdo, 'SELECT product_id, qty FROM production_estimates WHERE date = ?', [$ymd])->fetchAll(\PDO::FETCH_KEY_PAIR);
            $now = $this->clock->nowDb();
            foreach ($clean as $id => $qty) {
                if ($qty === 0) {
                    Database::run($this->pdo, 'DELETE FROM production_estimates WHERE date = ? AND product_id = ?', [$ymd, $id]);
                } else {
                    Database::run($this->pdo, 'INSERT INTO production_estimates (date, product_id, qty, updated_at) VALUES (?, ?, ?, ?)
                        ON DUPLICATE KEY UPDATE qty = VALUES(qty), updated_at = VALUES(updated_at)', [$ymd, $id, $qty, $now]);
                }
            }
            $this->audit->record($staff->userId, 'production.estimates', 'production', $ymd, ['estimates' => $before], ['estimates' => $clean], $ip);
        });

        return $this->day($date);
    }
}
