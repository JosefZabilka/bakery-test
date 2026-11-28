<?php

declare(strict_types=1);

namespace Bakery\Production;

use Bakery\Pickup\PickupRules;
use Bakery\Reservations\ReservationRepository;
use Bakery\Support\Database;

/**
 * Reads production state: item rows with their progress, parts, and per-order progress.
 * One query per kind for any number of orders (no N+1).
 *
 * Progress counts item rows ("N z M hotovo" in T04/V01) and pieces; an item is done when
 * it is packed (Zabaleno), baked counts Upečeno or Zabaleno.
 */
final class ProductionRepository
{
    public function __construct(private readonly \PDO $pdo) {}

    /**
     * @param list<int> $reservationIds
     * @return array<int, list<array<string, mixed>>> reservation id → item rows (view shape)
     */
    public function items(array $reservationIds): array
    {
        if ($reservationIds === []) {
            return [];
        }
        $out = array_fill_keys($reservationIds, []);
        foreach (Database::all($this->pdo, 'SELECT id, reservation_id, product_id, product_name_snapshot, qty, part_id, progress_status, done_by,
                done_by_name, done_at, version FROM reservation_items WHERE reservation_id IN (' . Database::placeholders($reservationIds) . ')
                ORDER BY reservation_id, id', $reservationIds) as $r) {
            $out[(int) $r['reservation_id']][] = self::itemView($r);
        }

        return $out;
    }

    /**
     * @param array<string, mixed> $r reservation_items row
     * @return array<string, mixed>
     */
    public static function itemView(array $r): array
    {
        return [
            'id' => (int) $r['id'],
            'productId' => (int) $r['product_id'],
            'name' => (string) $r['product_name_snapshot'],
            'qty' => (int) $r['qty'],
            'partId' => $r['part_id'] === null ? null : (int) $r['part_id'],
            'status' => (string) $r['progress_status'],
            'version' => (int) $r['version'],
            'doneBy' => $r['done_by_name'] === null ? null : ['id' => $r['done_by'] === null ? null : (int) $r['done_by'], 'name' => (string) $r['done_by_name']],
            'doneAt' => ReservationRepository::iso($r['done_at'] === null ? null : (string) $r['done_at']),
        ];
    }

    /**
     * @param list<int> $reservationIds
     * @return array<int, list<array<string, mixed>>> reservation id → parts (by due time, then order)
     */
    public function parts(array $reservationIds): array
    {
        if ($reservationIds === []) {
            return [];
        }
        $out = array_fill_keys($reservationIds, []);
        foreach (Database::all($this->pdo, 'SELECT p.id, p.reservation_id, p.name, p.due_time, p.baker_id, p.sort, b.name AS baker_name
                FROM order_parts p LEFT JOIN bakers b ON b.id = p.baker_id
                WHERE p.reservation_id IN (' . Database::placeholders($reservationIds) . ')
                ORDER BY p.reservation_id, p.due_time IS NULL, p.due_time, p.sort, p.id', $reservationIds) as $p) {
            $out[(int) $p['reservation_id']][] = [
                'id' => (int) $p['id'],
                'name' => (string) $p['name'],
                'dueTime' => $p['due_time'] === null ? null : substr((string) $p['due_time'], 0, 5),
                'baker' => $p['baker_id'] === null ? null : ['id' => (int) $p['baker_id'], 'name' => (string) $p['baker_name']],
            ];
        }

        return $out;
    }

    /**
     * @param list<array<string, mixed>> $items item views
     * @return array{items: array{done: int, baked: int, total: int}, pieces: array{packed: int, baked: int, total: int}, percent: int, done: bool}
     */
    public static function progress(array $items): array
    {
        $p = ['items' => ['done' => 0, 'baked' => 0, 'total' => 0], 'pieces' => ['packed' => 0, 'baked' => 0, 'total' => 0]];
        foreach ($items as $i) {
            $p['items']['total']++;
            $p['pieces']['total'] += $i['qty'];
            if ($i['status'] !== 'to_bake') {
                $p['items']['baked']++;
                $p['pieces']['baked'] += $i['qty'];
            }
            if ($i['status'] === 'packed') {
                $p['items']['done']++;
                $p['pieces']['packed'] += $i['qty'];
            }
        }
        $total = $p['items']['total'];

        return $p + [
            'percent' => $total === 0 ? 0 : (int) floor(100 * $p['items']['done'] / $total),
            'done' => $total > 0 && $p['items']['done'] === $total,
        ];
    }

    /**
     * The production block of one order (admin detail V01–V04, workshop detail T04/T13):
     * parts with their items and progress, items not in a part, whole-order progress.
     *
     * @param array<string, mixed> $row reservation row
     * @return array<string, mixed>
     */
    public function orderProduction(array $row, PickupRules $rules): array
    {
        $id = (int) $row['id'];

        return $this->orderBlocks([$id], $rules, [$id => $row])[$id];
    }

    /**
     * @param list<int> $ids
     * @param array<int, array<string, mixed>> $rows reservation rows by id
     * @return array<int, array<string, mixed>>
     */
    public function orderBlocks(array $ids, PickupRules $rules, array $rows): array
    {
        $items = $this->items($ids);
        $parts = $this->parts($ids);
        $out = [];
        foreach ($ids as $id) {
            $byPart = [];
            $loose = [];
            foreach ($items[$id] ?? [] as $item) {
                if ($item['partId'] === null) {
                    $loose[] = $item;
                } else {
                    $byPart[$item['partId']][] = $item;
                }
            }
            $partViews = [];
            foreach ($parts[$id] ?? [] as $part) {
                $partItems = $byPart[$part['id']] ?? [];
                $partViews[] = $part + ['items' => $partItems, 'progress' => self::progress($partItems)];
            }
            $row = $rows[$id];
            $out[$id] = [
                'large' => $rules->isLarge((int) $row['item_count'], (int) $row['total_czk']),
                'split' => $partViews !== [],
                'parts' => $partViews,
                'unassigned' => $loose,
                'progress' => self::progress($items[$id] ?? []),
            ];
        }

        return $out;
    }

    /**
     * Progress of many orders at once (admin list rows, workshop list).
     *
     * @param list<int> $ids
     * @return array<int, array<string, mixed>>
     */
    public function progressFor(array $ids): array
    {
        $items = $this->items($ids);
        $out = [];
        foreach ($ids as $id) {
            $out[$id] = self::progress($items[$id] ?? []);
        }

        return $out;
    }

    /**
     * Parts of many orders at once: how many, and how many are done (every item packed).
     *
     * @param list<int> $ids
     * @return array<int, array{total: int, done: int}> only orders that are split
     */
    public function partsSummary(array $ids): array
    {
        if ($ids === []) {
            return [];
        }
        $out = [];
        foreach (Database::all($this->pdo, 'SELECT p.reservation_id, p.id, COALESCE(SUM(ri.progress_status <> \'packed\'), 0) AS open, COUNT(ri.id) AS items
                FROM order_parts p LEFT JOIN reservation_items ri ON ri.part_id = p.id
                WHERE p.reservation_id IN (' . Database::placeholders($ids) . ') GROUP BY p.reservation_id, p.id', $ids) as $r) {
            $id = (int) $r['reservation_id'];
            $out[$id] ??= ['total' => 0, 'done' => 0];
            $out[$id]['total']++;
            $out[$id]['done'] += (int) $r['items'] > 0 && (int) $r['open'] === 0 ? 1 : 0;
        }

        return $out;
    }
}
