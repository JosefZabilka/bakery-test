<?php

declare(strict_types=1);

namespace Bakery\Stats;

use Bakery\Audit\AuditLog;
use Bakery\Auth\StaffSession;
use Bakery\Http\ApiError;
use Bakery\Pickup\PickupRules;
use Bakery\Support\Clock;
use Bakery\Support\Database;
use Bakery\Support\Settings;

/**
 * Statistiky objednávek (S01–S11, SM01). Rules: revenue = non-cancelled orders, prices incl.
 * VAT, dated by the pickup/delivery day; with a category filter only that category's item
 * lines count and an order counts when it has at least one such line. "Large" is a whole-order
 * property (pieces ≥ large_order_min_qty or total ≥ large_order_min_total_czk, Q22).
 */
final class StatsService
{
    public const LARGE_PER_PAGE = 10;
    public const CANCEL_SOURCES = ['customer', 'staff', 'no_show'];

    public function __construct(
        private readonly \PDO $pdo,
        private readonly Clock $clock,
        private readonly Settings $settings,
        private readonly AuditLog $audit,
    ) {}

    /** @return array<string, mixed> */
    public function summary(StatsFilter $f): array
    {
        $current = $this->totals($f);
        $previous = $this->totals($f->previous());
        $kpi = static fn(int $cur, int $prev): array => [
            'value' => $cur,
            'previous' => $prev,
            'deltaPct' => $prev === 0 ? null : round(($cur - $prev) / $prev * 100, 1),
        ];

        return [
            'filters' => $f->toArray(),
            'range' => ['from' => $f->from->format('Y-m-d'), 'to' => $f->to->format('Y-m-d'), 'days' => $f->length()],
            'previousRange' => ['from' => $f->previous()->from->format('Y-m-d'), 'to' => $f->previous()->to->format('Y-m-d')],
            'kpis' => [
                'orders' => $kpi($current['orders'], $previous['orders']),
                'revenueCzk' => $kpi($current['revenue'], $previous['revenue']),
                'averageCzk' => $kpi($current['average'], $previous['average']),
                'pieces' => $kpi($current['pieces'], $previous['pieces']),
                'cancelled' => $kpi($current['cancelled'], $previous['cancelled']) + ['ratePct' => $current['cancelRate']],
                'largeOrders' => $kpi($current['large'], $previous['large']),
            ],
            'fulfilment' => $this->fulfilment($f),
            'cancellations' => [
                'count' => $current['cancelled'],
                'ratePct' => $current['cancelRate'],
                'lostRevenueCzk' => $current['lost'],
                'byReason' => $current['reasons'],
            ],
            'largeOrderThreshold' => $this->threshold(),
            'empty' => $current['orders'] + $current['cancelled'] === 0,
            'deliveryEnabled' => $this->settings->bool('delivery_enabled', false),
            'categories' => array_map(
                static fn(array $c): array => ['id' => (int) $c['id'], 'slug' => $c['slug'], 'name' => $c['name']],
                Database::all($this->pdo, 'SELECT id, slug, name FROM product_categories ORDER BY sort, id')
            ),
        ];
    }

    /**
     * Bars of "Tržba po dnech" with both measures (the admin toggles Tržba/Objednávky).
     *
     * @return array<string, mixed>
     */
    public function series(StatsFilter $f, string $metric): array
    {
        if (!in_array($metric, ['revenue', 'orders'], true)) {
            throw ApiError::validation(['metric' => 'Metrika je revenue nebo orders.']);
        }
        [$amount, , $mParams] = $f->measures();
        [$where, $wParams] = $f->where();
        $byDay = [];
        foreach (Database::all($this->pdo, "SELECT r.pickup_date AS d, COUNT(*) AS orders, COALESCE(SUM({$amount}), 0) AS revenue
            FROM reservations r WHERE {$where} AND r.status <> 'cancelled' GROUP BY r.pickup_date", [...$mParams, ...$wParams]) as $row) {
            $byDay[(string) $row['d']] = ['orders' => (int) $row['orders'], 'revenue' => (int) $row['revenue']];
        }
        $granularity = $f->granularity();
        $closed = $granularity === 'day' ? $this->closedDays($f->from, $f->to) : [];
        $points = [];
        for ($day = $f->from; $day <= $f->to; $day = $day->modify('+1 day')) {
            $start = match ($granularity) {
                'week' => $day->modify('monday this week'),
                'month' => $day->modify('first day of this month'),
                default => $day,
            };
            $start = $start < $f->from ? $f->from : $start;
            $key = $start->format('Y-m-d');
            $points[$key] ??= ['start' => $key, 'end' => $key, 'revenueCzk' => 0, 'orders' => 0, 'closed' => false];
            $points[$key]['end'] = $day->format('Y-m-d');
            $points[$key]['revenueCzk'] += $byDay[$day->format('Y-m-d')]['revenue'] ?? 0;
            $points[$key]['orders'] += $byDay[$day->format('Y-m-d')]['orders'] ?? 0;
            if ($granularity === 'day') {
                $points[$key]['closed'] = isset($closed[$key]) && $points[$key]['orders'] === 0;
            }
        }

        return ['granularity' => $granularity, 'metric' => $metric, 'points' => array_values($points), 'filters' => $f->toArray()];
    }

    /** @return array<string, mixed> */
    public function topProducts(StatsFilter $f, string $by, int $limit): array
    {
        if (!in_array($by, ['revenue', 'qty'], true)) {
            throw ApiError::validation(['by' => 'Řazení je revenue nebo qty.']);
        }
        $limit = max(1, min(20, $limit));
        [$where, $params] = $f->where();
        $category = '';
        if ($f->categoryId !== null) {
            $category = ' AND p.category_id = ?';
            $params[] = $f->categoryId;
        }
        $base = "FROM reservation_items i JOIN reservations r ON r.id = i.reservation_id JOIN products p ON p.id = i.product_id
            LEFT JOIN product_categories c ON c.id = p.category_id
            WHERE {$where} AND r.status <> 'cancelled'{$category}";
        $totals = Database::run($this->pdo, "SELECT COALESCE(SUM(i.qty), 0) AS qty, COALESCE(SUM(i.unit_price_snapshot * i.qty), 0) AS revenue {$base}", $params)->fetch();
        $totals = is_array($totals) ? $totals : ['qty' => 0, 'revenue' => 0];
        $order = $by === 'qty' ? 'qty DESC, revenue DESC' : 'revenue DESC, qty DESC';
        $rows = Database::all($this->pdo, "SELECT i.product_id, MAX(p.name) AS name, MAX(c.name) AS category, SUM(i.qty) AS qty, SUM(i.unit_price_snapshot * i.qty) AS revenue
            {$base} GROUP BY i.product_id ORDER BY {$order}, name LIMIT {$limit}", $params);
        $total = (int) ($by === 'qty' ? $totals['qty'] : $totals['revenue']);

        return [
            'by' => $by,
            'products' => array_map(static fn(array $r): array => [
                'productId' => (int) $r['product_id'],
                'name' => $r['name'],
                'category' => $r['category'],
                'qty' => (int) $r['qty'],
                'revenueCzk' => (int) $r['revenue'],
                'sharePct' => $total === 0 ? 0.0 : round((int) ($by === 'qty' ? $r['qty'] : $r['revenue']) / $total * 100, 1),
            ], $rows),
            'totalQty' => (int) $totals['qty'],
            'totalRevenueCzk' => (int) $totals['revenue'],
            'filters' => $f->toArray(),
        ];
    }

    /**
     * Weekday × pickup window, number of (non-cancelled) orders.
     *
     * @return array<string, mixed>
     */
    public function heatmap(StatsFilter $f): array
    {
        [$where, $params] = $f->where();
        $windows = [];
        foreach (Database::all($this->pdo, 'SELECT DISTINCT start_time, end_time FROM pickup_windows WHERE deleted_at IS NULL') as $w) {
            $windows[self::windowKey((string) $w['start_time'], (string) $w['end_time'])] = true;
        }
        $counts = [];
        $max = 0;
        foreach (Database::all($this->pdo, "SELECT WEEKDAY(r.pickup_date) + 1 AS weekday, r.window_start, r.window_end, COUNT(*) AS n
            FROM reservations r WHERE {$where} AND r.status <> 'cancelled' GROUP BY weekday, r.window_start, r.window_end", $params) as $row) {
            $key = self::windowKey((string) $row['window_start'], (string) $row['window_end']);
            $windows[$key] = true;
            $counts[(int) $row['weekday']][$key] = ($counts[(int) $row['weekday']][$key] ?? 0) + (int) $row['n'];
            $max = max($max, $counts[(int) $row['weekday']][$key]);
        }
        $keys = array_keys($windows);
        sort($keys);
        $open = array_map('intval', Database::run($this->pdo, 'SELECT weekday FROM opening_hours')->fetchAll(\PDO::FETCH_COLUMN));
        $rows = [];
        for ($weekday = 1; $weekday <= 7; $weekday++) {
            if (!in_array($weekday, $open, true) && !isset($counts[$weekday])) {
                continue;
            }
            $rows[] = [
                'weekday' => $weekday,
                'cells' => array_map(static fn(string $k): array => ['window' => $k, 'orders' => $counts[$weekday][$k] ?? 0], $keys),
            ];
        }

        return ['windows' => $keys, 'rows' => $rows, 'max' => $max, 'filters' => $f->toArray()];
    }

    /** @return array<string, mixed> */
    public function largeOrders(StatsFilter $f, int $page): array
    {
        $page = max(1, min(10_000, $page));
        [$where, $params] = $f->where();
        $t = $this->threshold();
        $sql = "FROM reservations r WHERE {$where} AND r.status <> 'cancelled' AND (r.item_count >= ? OR r.total_czk >= ?)";
        $params = [...$params, $t['minQty'], $t['minTotalCzk']];
        $total = (int) Database::run($this->pdo, "SELECT COUNT(*) {$sql}", $params)->fetchColumn();
        $rows = Database::all($this->pdo, "SELECT r.id, r.number, r.customer_name, r.pickup_date, r.fulfilment, r.item_count, r.total_czk, r.status
            {$sql} ORDER BY r.pickup_date DESC, r.number DESC LIMIT " . self::LARGE_PER_PAGE . ' OFFSET ' . (($page - 1) * self::LARGE_PER_PAGE), $params);

        return [
            'orders' => array_map(static fn(array $r): array => [
                'id' => (int) $r['id'],
                'number' => (int) $r['number'],
                'customerName' => $r['customer_name'],
                'pickupDate' => $r['pickup_date'],
                'fulfilment' => $r['fulfilment'],
                'pieces' => (int) $r['item_count'],
                'totalCzk' => (int) $r['total_czk'],
                'status' => $r['status'],
            ], $rows),
            'total' => $total,
            'page' => $page,
            'perPage' => self::LARGE_PER_PAGE,
            'hasMore' => $page * self::LARGE_PER_PAGE < $total,
            'threshold' => $t,
        ];
    }

    /** @return array{minQty: int, minTotalCzk: int} */
    public function threshold(): array
    {
        $rules = PickupRules::fromSettings($this->settings);
        $a = $rules->toArray()['largeOrder'];

        return ['minQty' => (int) $a['minQty'], 'minTotalCzk' => (int) $a['minTotalCzk']];
    }

    /**
     * PUT /admin/settings/large-orders {minQty, minTotalCzk}: one threshold for Statistiky,
     * the stricter self-cancel deadline and phase 5's "Velká" flag (Q22).
     *
     * @param array<string, mixed> $body
     * @return array{minQty: int, minTotalCzk: int}
     */
    public function saveThreshold(array $body, StaffSession $me, string $ip): array
    {
        $qty = $body['minQty'] ?? null;
        $total = $body['minTotalCzk'] ?? null;
        $fields = [];
        if (!is_int($qty) || $qty < 1 || $qty > 10_000) {
            $fields['minQty'] = 'Počet kusů je celé číslo 1 až 10 000.';
        }
        if (!is_int($total) || $total < 1 || $total > 1_000_000) {
            $fields['minTotalCzk'] = 'Částka je celé číslo 1 až 1 000 000 Kč.';
        }
        if ($fields !== []) {
            throw ApiError::validation($fields);
        }
        Database::transaction($this->pdo, function () use ($qty, $total, $me, $ip): void {
            $before = $this->threshold();
            $now = $this->clock->nowDb();
            $this->settings->set('large_order_min_qty', (string) $qty, $now);
            $this->settings->set('large_order_min_total_czk', (string) $total, $now);
            $this->audit->record($me->userId, 'settings.large_orders', 'settings', 'large_orders', $before, ['minQty' => $qty, 'minTotalCzk' => $total], $ip);
        });

        return $this->threshold();
    }

    /**
     * Rows for the export, all statuses (cancelled with their Stav). Generators keep memory flat.
     *
     * @return \Generator<int, array<string, mixed>>
     */
    public function orderRows(StatsFilter $f): \Generator
    {
        [$amount, $pieces, $mParams] = $f->measures();
        [$where, $wParams] = $f->where();
        $stmt = Database::run($this->pdo, "SELECT r.number, r.pickup_date, r.window_start, r.window_end, r.fulfilment, r.channel, r.customer_name,
                {$pieces} AS pieces, {$amount} AS amount, r.status, r.cancel_source, r.created_at
            FROM reservations r WHERE {$where} ORDER BY r.pickup_date, r.window_start, r.number", [...$mParams, ...$mParams, ...$wParams]);
        while (($r = $stmt->fetch(\PDO::FETCH_ASSOC)) !== false) {
            yield $r;
        }
    }

    /** @return \Generator<int, array<string, mixed>> */
    public function itemRows(StatsFilter $f): \Generator
    {
        [$where, $params] = $f->where();
        $category = '';
        if ($f->categoryId !== null) {
            $category = ' AND p.category_id = ?';
            $params[] = $f->categoryId;
        }
        $stmt = Database::run($this->pdo, "SELECT r.number, r.pickup_date, i.product_name_snapshot, c.name AS category, i.unit_price_snapshot, i.qty, r.status
            FROM reservation_items i JOIN reservations r ON r.id = i.reservation_id JOIN products p ON p.id = i.product_id
            JOIN product_categories c ON c.id = p.category_id
            WHERE {$where}{$category} ORDER BY r.pickup_date, r.number, i.id", $params);
        while (($r = $stmt->fetch(\PDO::FETCH_ASSOC)) !== false) {
            yield $r;
        }
    }

    /**
     * One row per day of the range.
     *
     * @return list<array{date: string, orders: int, revenue: int, pieces: int, cancelled: int, lost: int}>
     */
    public function dailyRows(StatsFilter $f): array
    {
        [$amount, $pieces, $mParams] = $f->measures();
        [$where, $wParams] = $f->where();
        $byDay = [];
        foreach (Database::all($this->pdo, "SELECT x.d, SUM(x.status <> 'cancelled') AS orders,
                COALESCE(SUM(CASE WHEN x.status <> 'cancelled' THEN x.amount END), 0) AS revenue,
                COALESCE(SUM(CASE WHEN x.status <> 'cancelled' THEN x.pieces END), 0) AS pieces,
                SUM(x.status = 'cancelled') AS cancelled,
                COALESCE(SUM(CASE WHEN x.status = 'cancelled' THEN x.amount END), 0) AS lost
            FROM (SELECT r.pickup_date AS d, r.status, {$amount} AS amount, {$pieces} AS pieces FROM reservations r WHERE {$where}) x
            GROUP BY x.d", [...$mParams, ...$mParams, ...$wParams]) as $row) {
            $byDay[(string) $row['d']] = $row;
        }
        $rows = [];
        for ($day = $f->from; $day <= $f->to; $day = $day->modify('+1 day')) {
            $r = $byDay[$day->format('Y-m-d')] ?? null;
            $rows[] = [
                'date' => $day->format('Y-m-d'),
                'orders' => (int) ($r['orders'] ?? 0),
                'revenue' => (int) ($r['revenue'] ?? 0),
                'pieces' => (int) ($r['pieces'] ?? 0),
                'cancelled' => (int) ($r['cancelled'] ?? 0),
                'lost' => (int) ($r['lost'] ?? 0),
            ];
        }

        return $rows;
    }

    public function count(StatsFilter $f): int
    {
        [$where, $params] = $f->where();

        return (int) Database::run($this->pdo, "SELECT COUNT(*) FROM reservations r WHERE {$where}", $params)->fetchColumn();
    }

    /** @return array<string, mixed> */
    private function totals(StatsFilter $f): array
    {
        [$amount, $pieces, $mParams] = $f->measures();
        [$where, $wParams] = $f->where();
        $t = $this->threshold();
        $row = Database::run(
            $this->pdo,
            "SELECT
                COALESCE(SUM(x.status <> 'cancelled'), 0) AS orders,
                COALESCE(SUM(CASE WHEN x.status <> 'cancelled' THEN x.amount END), 0) AS revenue,
                COALESCE(SUM(CASE WHEN x.status <> 'cancelled' THEN x.pieces END), 0) AS pieces,
                COALESCE(SUM(x.status = 'cancelled'), 0) AS cancelled,
                COALESCE(SUM(CASE WHEN x.status = 'cancelled' THEN x.amount END), 0) AS lost,
                COALESCE(SUM(x.status = 'cancelled' AND x.cancel_source = 'customer'), 0) AS by_customer,
                COALESCE(SUM(x.status = 'cancelled' AND x.cancel_source = 'no_show'), 0) AS by_no_show,
                COALESCE(SUM(x.status <> 'cancelled' AND (x.item_count >= ? OR x.total_czk >= ?)), 0) AS large
            FROM (SELECT r.status, r.cancel_source, r.item_count, r.total_czk, {$amount} AS amount, {$pieces} AS pieces FROM reservations r WHERE {$where}) x",
            [$t['minQty'], $t['minTotalCzk'], ...$mParams, ...$mParams, ...$wParams]
        )->fetch();
        $row = is_array($row) ? $row : [];
        $orders = (int) ($row['orders'] ?? 0);
        $revenue = (int) ($row['revenue'] ?? 0);
        $cancelled = (int) ($row['cancelled'] ?? 0);
        $byCustomer = (int) ($row['by_customer'] ?? 0);
        $byNoShow = (int) ($row['by_no_show'] ?? 0);

        return [
            'orders' => $orders,
            'revenue' => $revenue,
            'average' => $orders > 0 ? (int) round($revenue / $orders) : 0,
            'pieces' => (int) ($row['pieces'] ?? 0),
            'cancelled' => $cancelled,
            'cancelRate' => $orders + $cancelled > 0 ? round($cancelled / ($orders + $cancelled) * 100, 1) : 0.0,
            'lost' => (int) ($row['lost'] ?? 0),
            // Older cancels without a source were made in the shop.
            'reasons' => ['customer' => $byCustomer, 'staff' => $cancelled - $byCustomer - $byNoShow, 'no_show' => $byNoShow],
            'large' => (int) ($row['large'] ?? 0),
        ];
    }

    /** @return array<string, array<string, mixed>> */
    private function fulfilment(StatsFilter $f): array
    {
        [$amount, , $mParams] = $f->measures();
        [$where, $wParams] = $f->where();
        $out = [];
        $all = 0;
        foreach (Database::all($this->pdo, "SELECT r.fulfilment, COUNT(*) AS orders, COALESCE(SUM({$amount}), 0) AS revenue
            FROM reservations r WHERE {$where} AND r.status <> 'cancelled' GROUP BY r.fulfilment", [...$mParams, ...$wParams]) as $row) {
            $out[(string) $row['fulfilment']] = ['orders' => (int) $row['orders'], 'revenue' => (int) $row['revenue']];
            $all += (int) $row['orders'];
        }
        $result = [];
        foreach (['pickup', 'delivery'] as $kind) {
            $o = $out[$kind]['orders'] ?? 0;
            $rev = $out[$kind]['revenue'] ?? 0;
            $result[$kind] = [
                'orders' => $o,
                'sharePct' => $all === 0 ? 0.0 : round($o / $all * 100, 1),
                'revenueCzk' => $rev,
                'averageCzk' => $o > 0 ? (int) round($rev / $o) : 0,
            ];
        }

        return $result;
    }

    /**
     * Days the shop is closed (closed_days, weekdays without hours or windows).
     *
     * @return array<string, true>
     */
    private function closedDays(\DateTimeImmutable $from, \DateTimeImmutable $to): array
    {
        $closed = [];
        foreach (Database::run($this->pdo, 'SELECT date FROM closed_days WHERE date BETWEEN ? AND ?', [$from->format('Y-m-d'), $to->format('Y-m-d')])->fetchAll(\PDO::FETCH_COLUMN) as $d) {
            $closed[(string) $d] = true;
        }
        $hours = array_map('intval', Database::run($this->pdo, 'SELECT weekday FROM opening_hours')->fetchAll(\PDO::FETCH_COLUMN));
        $windows = array_map('intval', Database::run($this->pdo, 'SELECT DISTINCT weekday FROM pickup_windows WHERE deleted_at IS NULL')->fetchAll(\PDO::FETCH_COLUMN));
        for ($day = $from; $day <= $to; $day = $day->modify('+1 day')) {
            $weekday = (int) $day->format('N');
            if (!in_array($weekday, $hours, true) || !in_array($weekday, $windows, true)) {
                $closed[$day->format('Y-m-d')] = true;
            }
        }

        return $closed;
    }

    private static function windowKey(string $start, string $end): string
    {
        return substr($start, 0, 5) . '–' . substr($end, 0, 5);
    }
}
