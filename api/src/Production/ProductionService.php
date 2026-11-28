<?php

declare(strict_types=1);

namespace Bakery\Production;

use Bakery\Audit\AuditLog;
use Bakery\Auth\StaffSession;
use Bakery\Delivery\DeliveryRepository;
use Bakery\Http\ApiError;
use Bakery\Pickup\PickupCalendar;
use Bakery\Pickup\PickupRules;
use Bakery\Support\Clock;
use Bakery\Support\Database;

/**
 * Výroba – denní list (P01–P05): per product the pieces of the day's active orders (web +
 * phone, incl. picked up; large orders also shown on their own), the walk-in estimate and
 * the total to bake, with progress (Upečeno x / y), expandable to the orders and their
 * items behind it. Large orders (Velké objednávky, V01–V05) and the workshop list (T04,
 * T12, TM05) read the same data.
 *
 * Walk-in estimate: the day's saved value, else the average of the saved values of the
 * last 4 same weekdays (rounded, only weeks that have one). Saving a day makes it manual.
 */
final class ProductionService
{
    public const AVERAGE_WEEKS = 4;

    public function __construct(
        private readonly \PDO $pdo,
        private readonly Clock $clock,
        private readonly AuditLog $audit,
        private readonly ProductionRepository $production,
        private readonly PickupRules $rules,
    ) {}

    /** @return array<string, mixed> */
    public function day(\DateTimeImmutable $date): array
    {
        $ymd = $date->format('Y-m-d');
        $orders = Database::all($this->pdo, 'SELECT ri.id AS item_id, ri.product_id, ri.qty, ri.part_id, ri.progress_status, ri.version,
                r.id, r.number, r.customer_name, r.status, r.channel, r.window_start, r.window_end, r.item_count, r.total_czk, p.name AS part_name
            FROM reservation_items ri JOIN reservations r ON r.id = ri.reservation_id LEFT JOIN order_parts p ON p.id = ri.part_id
            WHERE r.pickup_date = ? AND r.status IN (' . Database::placeholders(PickupCalendar::ACTIVE) . ')
            ORDER BY r.window_start, r.number, ri.id', [$ymd, ...PickupCalendar::ACTIVE]);
        $manual = Database::run($this->pdo, 'SELECT product_id, qty FROM production_estimates WHERE date = ?', [$ymd])->fetchAll(\PDO::FETCH_KEY_PAIR);
        $estimateBaked = array_flip(array_map('intval', Database::run($this->pdo, 'SELECT product_id FROM production_estimate_bakes WHERE date = ?', [$ymd])->fetchAll(\PDO::FETCH_COLUMN)));
        $averages = $this->averages($date);

        // product → reservation → order entry (one per order even when its line is split)
        $byProduct = [];
        foreach ($orders as $o) {
            $pid = (int) $o['product_id'];
            $rid = (int) $o['id'];
            $entry = $byProduct[$pid][$rid] ?? [
                'reservationId' => $rid,
                'number' => (int) $o['number'],
                'customerName' => $o['customer_name'],
                'status' => $o['status'],
                'channel' => $o['channel'],
                'window' => ['start' => substr((string) $o['window_start'], 0, 5), 'end' => substr((string) $o['window_end'], 0, 5)],
                'large' => $this->rules->isLarge((int) $o['item_count'], (int) $o['total_czk']),
                'qty' => 0,
                'baked' => 0,
                'packed' => 0,
                'items' => [],
            ];
            $qty = (int) $o['qty'];
            $entry['qty'] += $qty;
            $entry['baked'] += $o['progress_status'] !== 'to_bake' ? $qty : 0;
            $entry['packed'] += $o['progress_status'] === 'packed' ? $qty : 0;
            $entry['items'][] = [
                'id' => (int) $o['item_id'],
                'qty' => $qty,
                'status' => $o['progress_status'],
                'version' => (int) $o['version'],
                'part' => $o['part_id'] === null ? null : ['id' => (int) $o['part_id'], 'name' => $o['part_name']],
            ];
            $byProduct[$pid][$rid] = $entry;
        }
        $ids = array_values(array_unique([...array_keys($byProduct), ...array_map('intval', array_keys($manual)), ...array_keys($averages)]));
        $products = $ids === [] ? [] : Database::all($this->pdo, 'SELECT p.id, p.name, p.deleted_at, c.slug, c.name AS category_name, c.sort
            FROM products p JOIN product_categories c ON c.id = p.category_id WHERE p.id IN (' . Database::placeholders($ids) . ')
            ORDER BY c.sort, p.sort, p.name', $ids);

        $rows = [];
        $totals = ['reserved' => 0, 'large' => 0, 'estimate' => 0, 'total' => 0, 'baked' => 0, 'packed' => 0, 'estimateBaked' => 0];
        foreach ($products as $p) {
            $id = (int) $p['id'];
            $entries = array_values($byProduct[$id] ?? []);
            $reserved = array_sum(array_column($entries, 'qty'));
            $large = array_sum(array_map(static fn(array $e): int => $e['large'] ? $e['qty'] : 0, $entries));
            $average = $averages[$id] ?? null;
            $source = isset($manual[$id]) ? 'manual' : ($average !== null ? 'average' : 'none');
            $estimate = (int) ($manual[$id] ?? $average ?? 0);
            $baked = array_sum(array_column($entries, 'baked'));
            $packed = array_sum(array_column($entries, 'packed'));
            // The shop estimate counts as baked (all of it) once its sub-row is ticked for the day.
            $isEstimateBaked = isset($estimateBaked[$id]);
            $rows[] = [
                'productId' => $id,
                'name' => $p['name'],
                'category' => ['slug' => $p['slug'], 'name' => $p['category_name']],
                'reserved' => $reserved,
                'large' => $large,
                'regular' => $reserved - $large,
                'estimate' => $estimate,
                'estimateSource' => $source,
                'average' => $average,
                'estimateBaked' => $isEstimateBaked,
                'total' => $reserved + $estimate,
                'baked' => $baked,
                'packed' => $packed,
                'orders' => $entries,
            ];
            $totals['estimateBaked'] += $isEstimateBaked ? $estimate : 0;
            foreach (['reserved' => $reserved, 'large' => $large, 'estimate' => $estimate, 'total' => $reserved + $estimate, 'baked' => $baked, 'packed' => $packed] as $k => $v) {
                $totals[$k] += $v;
            }
        }

        return [
            'date' => $ymd,
            'products' => $rows,
            'totals' => $totals + ['orders' => count(array_unique(array_column($orders, 'id')))],
            'averageWeeks' => self::AVERAGE_WEEKS,
        ];
    }

    /**
     * Average of the saved walk-in estimates of the last 4 same weekdays.
     *
     * @return array<int, int> product id → rounded average
     */
    public function averages(\DateTimeImmutable $date): array
    {
        $days = [];
        for ($w = 1; $w <= self::AVERAGE_WEEKS; $w++) {
            $days[] = $date->modify("-{$w} weeks")->format('Y-m-d');
        }
        $out = [];
        foreach (Database::all($this->pdo, 'SELECT product_id, AVG(qty) AS avg_qty FROM production_estimates WHERE date IN (' . Database::placeholders($days) . ')
                GROUP BY product_id', $days) as $r) {
            $out[(int) $r['product_id']] = (int) round((float) $r['avg_qty']);
        }

        return $out;
    }

    /**
     * Velké objednávky of a day (V01–V05): every non-cancelled large order with its parts
     * and progress; `split` false = «Zatím nerozdělená» (V04).
     *
     * @return array<string, mixed>
     */
    public function largeOrders(\DateTimeImmutable $date): array
    {
        $rows = Database::all($this->pdo, 'SELECT * FROM reservations WHERE pickup_date = ? AND status <> \'cancelled\'
            AND (item_count >= ? OR total_czk >= ?) ORDER BY window_start, number', [
            $date->format('Y-m-d'), $this->rules->largeOrderMinQty, $this->rules->largeOrderMinTotalCzk,
        ]);
        $byId = [];
        foreach ($rows as $r) {
            $byId[(int) $r['id']] = $r;
        }
        $blocks = $this->production->orderBlocks(array_keys($byId), $this->rules, $byId);
        $orders = [];
        $counts = ['total' => 0, 'split' => 0, 'notSplit' => 0, 'ready' => 0];
        foreach ($byId as $id => $r) {
            $block = $blocks[$id];
            $orders[] = [
                'id' => $id,
                'number' => (int) $r['number'],
                'customerName' => $r['customer_name'],
                'channel' => $r['channel'],
                'fulfilment' => $r['fulfilment'],
                'window' => ['start' => substr((string) $r['window_start'], 0, 5), 'end' => substr((string) $r['window_end'], 0, 5)],
                'status' => $r['status'],
                'pieces' => (int) $r['item_count'],
                'totalCzk' => (int) $r['total_czk'],
                'note' => $r['note'],
            ] + $block;
            $counts['total']++;
            $counts[$block['split'] ? 'split' : 'notSplit']++;
            $counts['ready'] += in_array($r['status'], ['ready', 'picked_up'], true) ? 1 : 0;
        }

        return [
            'date' => $date->format('Y-m-d'),
            'threshold' => ['minQty' => $this->rules->largeOrderMinQty, 'minTotalCzk' => $this->rules->largeOrderMinTotalCzk],
            'orders' => $orders,
            'counts' => $counts,
        ];
    }

    /**
     * Objednávky dnes for the workshop (T04, T12, TM05): the day's orders that are not
     * cancelled, by pickup time. Filter groups: in_production (Ve výrobě), waiting (Čekají =
     * Nová/Potvrzená), done (Hotové = Připravená/Vydaná). No contact data on the shared device.
     *
     * @return array<string, mixed>
     */
    public function workshopOrders(\DateTimeImmutable $date, string $filter): array
    {
        $rows = Database::all($this->pdo, 'SELECT * FROM reservations WHERE pickup_date = ? AND status <> \'cancelled\' ORDER BY window_start, number', [$date->format('Y-m-d')]);
        $ids = array_map(static fn(array $r): int => (int) $r['id'], $rows);
        $progress = $this->production->progressFor($ids);
        $deliveries = (new DeliveryRepository($this->pdo))->forReservations($ids);
        $counts = ['all' => 0, 'in_production' => 0, 'waiting' => 0, 'done' => 0];
        $orders = [];
        foreach ($rows as $r) {
            $group = self::group((string) $r['status']);
            $counts['all']++;
            $counts[$group]++;
            if ($filter !== 'all' && $filter !== $group) {
                continue;
            }
            $orders[] = $this->workshopRow($r, $progress[(int) $r['id']], $deliveries[(int) $r['id']] ?? null) + ['group' => $group];
        }

        return ['date' => $date->format('Y-m-d'), 'filter' => $filter, 'orders' => $orders, 'counts' => $counts, 'serverTime' => $this->clock->local()->format(DATE_ATOM)];
    }

    /**
     * Workshop detail (T04/T13/TM06): parts by due time with item rows, items without a
     * part, the note (allergies) and the next unfinished order of the day.
     *
     * @return array<string, mixed>
     */
    public function workshopOrder(int $id): array
    {
        $row = Database::run($this->pdo, 'SELECT * FROM reservations WHERE id = ?', [$id])->fetch();
        if (!is_array($row) || $row['status'] === 'cancelled') {
            throw new ApiError(404, 'not_found', 'Objednávka nenalezena nebo je zrušená.');
        }
        $block = $this->production->orderProduction($row, $this->rules);
        $next = Database::run($this->pdo, 'SELECT id FROM reservations WHERE pickup_date = ? AND status IN (\'new\', \'confirmed\', \'in_production\') AND id <> ?
            AND (window_start > ? OR (window_start = ? AND number > ?)) ORDER BY window_start, number LIMIT 1', [
            $row['pickup_date'], $id, $row['window_start'], $row['window_start'], $row['number'],
        ])->fetchColumn();

        return $this->workshopRow($row, $block['progress'], (new DeliveryRepository($this->pdo))->forReservation($id)) + [
            'group' => self::group((string) $row['status']),
            'note' => $row['note'],
            'large' => $block['large'],
            'parts' => $block['parts'],
            'unassigned' => $block['unassigned'],
            'nextOrderId' => $next === false ? null : (int) $next,
            'serverTime' => $this->clock->local()->format(DATE_ATOM),
        ];
    }

    /**
     * PUT /admin/production/{date}/estimates {items: [{productId, qty}]}: qty 0–9999 is the day's own
     * value (0 included); qty null removes it, so the day falls back to the 4-week average.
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
            if (!is_int($id) || $id <= 0 || ($qty !== null && (!is_int($qty) || $qty < 0 || $qty > 9999))) {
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
                if ($qty === null) {
                    Database::run($this->pdo, 'DELETE FROM production_estimates WHERE date = ? AND product_id = ?', [$ymd, $id]);
                } else {
                    Database::run($this->pdo, 'INSERT INTO production_estimates (date, product_id, qty, updated_at) VALUES (?, ?, ?, ?) AS new
                        ON DUPLICATE KEY UPDATE qty = new.qty, updated_at = new.updated_at', [$ymd, $id, $qty, $now]);
                }
            }
            $this->audit->record($staff->userId, 'production.estimates', 'production', $ymd, ['estimates' => $before], ['estimates' => $clean], $ip);
        });

        return $this->day($date);
    }

    /**
     * PUT /admin/production/{date}/estimates/{productId}/baked {baked: bool}: the shop-estimate
     * sub-row of Výroba ticked (Upečeno) or unticked. Idempotent.
     *
     * @param array<string, mixed> $body
     * @return array<string, mixed> the day as GET /admin/production
     */
    public function setEstimateBaked(\DateTimeImmutable $date, int $productId, array $body, StaffSession $staff, string $ip): array
    {
        $baked = $body['baked'] ?? null;
        if (!is_bool($baked)) {
            throw ApiError::validation(['baked' => 'Hodnota je true nebo false.']);
        }
        if ((int) Database::run($this->pdo, 'SELECT COUNT(*) FROM products WHERE id = ?', [$productId])->fetchColumn() === 0) {
            throw new ApiError(404, 'not_found', 'Produkt neexistuje.');
        }
        $ymd = $date->format('Y-m-d');
        Database::transaction($this->pdo, function () use ($baked, $ymd, $productId, $staff, $ip): void {
            if ($baked) {
                Database::run($this->pdo, 'INSERT IGNORE INTO production_estimate_bakes (date, product_id, staff_user_id, baked_at) VALUES (?, ?, ?, ?)', [$ymd, $productId, $staff->userId, $this->clock->nowDb()]);
            } else {
                Database::run($this->pdo, 'DELETE FROM production_estimate_bakes WHERE date = ? AND product_id = ?', [$ymd, $productId]);
            }
            $this->audit->record($staff->userId, 'production.estimate_baked', 'production', $ymd, null, ['productId' => $productId, 'baked' => $baked], $ip);
        });

        return $this->day($date);
    }

    public static function group(string $status): string
    {
        return match ($status) {
            'in_production' => 'in_production',
            'ready', 'picked_up' => 'done',
            default => 'waiting',
        };
    }

    /**
     * @param array<string, mixed> $r reservation row
     * @param array<string, mixed> $progress
     * @param array<string, mixed>|null $request delivery request
     * @return array<string, mixed>
     */
    private function workshopRow(array $r, array $progress, ?array $request = null): array
    {
        return [
            'id' => (int) $r['id'],
            'number' => (int) $r['number'],
            'pickupDate' => $r['pickup_date'],
            'customerName' => $r['customer_name'],
            'fulfilment' => $r['fulfilment'],
            'window' => ['start' => substr((string) $r['window_start'], 0, 5), 'end' => substr((string) $r['window_end'], 0, 5)],
            'status' => $r['status'],
            'pieces' => (int) $r['item_count'],
            'hasNote' => is_string($r['note']) && $r['note'] !== '',
            'large' => $this->rules->isLarge((int) $r['item_count'], (int) $r['total_czk']),
            'progress' => $progress,
            // Pickup/delivery tag: stage + slot only (no address on the shared device).
            'delivery' => $r['fulfilment'] === 'delivery' && $request !== null ? DeliveryRepository::tag($request) : null,
        ];
    }
}
