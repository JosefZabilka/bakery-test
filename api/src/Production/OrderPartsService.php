<?php

declare(strict_types=1);

namespace Bakery\Production;

use Bakery\Audit\AuditLog;
use Bakery\Auth\StaffSession;
use Bakery\Http\ApiError;
use Bakery\Pickup\PickupRules;
use Bakery\Reservations\ReservationRepository;
use Bakery\Support\Clock;
use Bakery\Support\Database;

/**
 * «Rozdělit na části» (V06): PUT /admin/reservations/{id}/parts replaces the parts of an
 * order. Every item goes to exactly one part; to bake one line in two batches (Q16) the
 * line is split by quantity (`{itemId, qty}` twice): the first share keeps the row (and its
 * progress), each further share becomes a new row of the same product and price. An empty
 * list removes the split and merges such rows back. Any order can be split; the admin
 * offers it for large ones.
 */
final class OrderPartsService
{
    public const MAX_PARTS = 20;
    public const NAME_MAX = 60;

    public function __construct(
        private readonly \PDO $pdo,
        private readonly Clock $clock,
        private readonly ReservationRepository $repo,
        private readonly ProductionRepository $production,
        private readonly AuditLog $audit,
    ) {}

    /**
     * @param array<string, mixed> $body {parts: [{id?, name, dueTime?, bakerId?, items: [{itemId, qty?}]}]}
     * @return array<string, mixed> the order's production block
     */
    public function replace(int $reservationId, array $body, StaffSession $staff, string $ip, PickupRules $rules): array
    {
        $parts = $body['parts'] ?? null;
        if (!is_array($parts) || !array_is_list($parts)) {
            throw ApiError::validation(['parts' => 'Pošlete seznam částí.']);
        }
        if (count($parts) > self::MAX_PARTS) {
            throw ApiError::validation(['parts' => 'Nejvýše ' . self::MAX_PARTS . ' částí.']);
        }

        return Database::retryingTransaction($this->pdo, function () use ($reservationId, $parts, $staff, $ip, $rules): array {
            $row = $this->repo->get($reservationId, true);
            if (!in_array($row['status'], OrderStatusSync::OPEN, true)) {
                throw new ApiError(409, 'not_editable', 'Vydanou ani zrušenou objednávku nejde rozdělit.');
            }
            $items = [];
            foreach (Database::all($this->pdo, 'SELECT * FROM reservation_items WHERE reservation_id = ? ORDER BY id FOR UPDATE', [$reservationId]) as $i) {
                $items[(int) $i['id']] = $i;
            }
            $existing = array_values(array_map('intval', Database::run($this->pdo, 'SELECT id FROM order_parts WHERE reservation_id = ?', [$reservationId])->fetchAll(\PDO::FETCH_COLUMN)));
            [$clean, $allocations] = $this->validate($parts, $items, $existing);
            $before = $this->production->orderProduction($row, $rules);
            $now = $this->clock->nowDb();

            // Parts: keep (update) the ones sent with an id, delete the rest, add new ones.
            $keep = array_values(array_filter(array_column($clean, 'id'), 'is_int'));
            $drop = array_values(array_diff($existing, $keep));
            if ($drop !== []) {
                Database::run($this->pdo, 'DELETE FROM order_parts WHERE id IN (' . Database::placeholders($drop) . ')', $drop);
            }
            $partIds = [];
            foreach ($clean as $sort => $p) {
                if (is_int($p['id'])) {
                    Database::run($this->pdo, 'UPDATE order_parts SET name = ?, due_time = ?, baker_id = ?, sort = ?, updated_at = ? WHERE id = ?', [
                        $p['name'], $p['dueTime'], $p['bakerId'], $sort, $now, $p['id'],
                    ]);
                    $partIds[$sort] = $p['id'];
                } else {
                    Database::run($this->pdo, 'INSERT INTO order_parts (reservation_id, name, due_time, baker_id, sort, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
                        $reservationId, $p['name'], $p['dueTime'], $p['bakerId'], $sort, $now,
                    ]);
                    $partIds[$sort] = (int) $this->pdo->lastInsertId();
                }
            }

            if ($clean === []) {
                $this->unsplit($reservationId, $items);
            } else {
                foreach ($allocations as $itemId => $shares) {
                    $item = $items[$itemId];
                    foreach ($shares as $n => [$sort, $qty]) {
                        if ($n === 0) {
                            $qtyChanged = $qty !== (int) $item['qty'];
                            Database::run($this->pdo, 'UPDATE reservation_items SET part_id = ?, qty = ?, version = version + ? WHERE id = ?', [
                                $partIds[$sort], $qty, (int) $qtyChanged, $itemId,
                            ]);
                            continue;
                        }
                        // A further share of the same line: same product, price and progress.
                        Database::run($this->pdo, 'INSERT INTO reservation_items (reservation_id, product_id, product_name_snapshot, unit_price_snapshot, qty,
                                part_id, progress_status, done_by, done_by_name, done_at, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)', [
                            $reservationId, $item['product_id'], $item['product_name_snapshot'], $item['unit_price_snapshot'], $qty,
                            $partIds[$sort], $item['progress_status'], $item['done_by'], $item['done_by_name'], $item['done_at'],
                        ]);
                    }
                }
            }

            $after = $this->production->orderProduction($row, $rules);
            $this->audit->record($staff->userId, 'reservation.parts', 'reservation', $reservationId, self::auditShape($before), self::auditShape($after), $ip);

            return $after;
        });
    }

    /**
     * @param list<mixed> $parts
     * @param array<int, array<string, mixed>> $items rows by id
     * @param list<int> $existing part ids of this order
     * @return array{0: list<array{id: int|null, name: string, dueTime: string|null, bakerId: int|null}>, 1: array<int, list<array{0: int, 1: int}>>}
     */
    private function validate(array $parts, array $items, array $existing): array
    {
        $fields = [];
        $clean = [];
        $names = [];
        $allocations = [];
        $allocated = [];
        foreach ($parts as $i => $p) {
            if (!is_array($p)) {
                $fields["parts.{$i}"] = 'Neplatná část.';
                continue;
            }
            $id = $p['id'] ?? null;
            if ($id !== null && (!is_int($id) || !in_array($id, $existing, true))) {
                $fields["parts.{$i}.id"] = 'Tato část k objednávce nepatří.';
            }
            $name = is_string($p['name'] ?? null) ? trim((string) preg_replace('/\s+/u', ' ', $p['name'])) : '';
            if ($name === '') {
                $fields["parts.{$i}.name"] = 'Napište název části.';
            } elseif (mb_strlen($name) > self::NAME_MAX) {
                $fields["parts.{$i}.name"] = 'Název má nejvýš ' . self::NAME_MAX . ' znaků.';
            } elseif (isset($names[mb_strtolower($name)])) {
                $fields["parts.{$i}.name"] = 'Části musí mít různé názvy.';
            }
            $names[mb_strtolower($name)] = true;
            $due = $p['dueTime'] ?? null;
            if ($due === '') {
                $due = null;
            }
            if ($due !== null && (!is_string($due) || preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $due) !== 1)) {
                $fields["parts.{$i}.dueTime"] = 'Čas zadejte jako HH:MM.';
                $due = null;
            }
            $baker = $p['bakerId'] ?? null;
            if ($baker !== null && (!is_int($baker) || Database::run($this->pdo, 'SELECT 1 FROM bakers WHERE id = ?', [$baker])->fetch() === false)) {
                $fields["parts.{$i}.bakerId"] = 'Pekař není v seznamu.';
                $baker = null;
            }
            $lines = $p['items'] ?? null;
            if (!is_array($lines) || !array_is_list($lines) || $lines === []) {
                $fields["parts.{$i}.items"] = 'Přiřaďte části aspoň jednu položku.';
                $lines = [];
            }
            foreach ($lines as $j => $line) {
                $itemId = is_array($line) ? ($line['itemId'] ?? null) : null;
                if (!is_int($itemId) || !isset($items[$itemId])) {
                    $fields["parts.{$i}.items.{$j}"] = 'Položka k objednávce nepatří.';
                    continue;
                }
                $qty = $line['qty'] ?? (int) $items[$itemId]['qty'];
                if (!is_int($qty) || $qty < 1) {
                    $fields["parts.{$i}.items.{$j}.qty"] = 'Množství je kladné celé číslo.';
                    continue;
                }
                $allocations[$itemId][] = [count($clean), $qty];
                $allocated[$itemId] = ($allocated[$itemId] ?? 0) + $qty;
            }
            $clean[] = ['id' => is_int($id) ? $id : null, 'name' => $name, 'dueTime' => is_string($due) ? $due . ':00' : null, 'bakerId' => is_int($baker) ? $baker : null];
        }
        if ($clean !== [] && $fields === []) {
            $wrong = [];
            foreach ($items as $itemId => $item) {
                if (($allocated[$itemId] ?? 0) !== (int) $item['qty']) {
                    $wrong[] = ['itemId' => $itemId, 'name' => (string) $item['product_name_snapshot'], 'qty' => (int) $item['qty'], 'assigned' => $allocated[$itemId] ?? 0];
                }
            }
            if ($wrong !== []) {
                throw new ApiError(422, 'validation_failed', 'Každou položku přiřaďte právě jedné části (u rozdělené položky musí množství sedět).', [
                    'items' => 'Některé položky nejsou přiřazené celé nebo jsou přiřazené víckrát.',
                ], ['items' => $wrong]);
            }
        }
        if ($fields !== []) {
            throw ApiError::validation($fields);
        }

        return [$clean, $allocations];
    }

    /**
     * No parts: every row loses its part; rows split from one line merge back into the
     * oldest (its progress stays when all shares had the same status, else K upečení).
     *
     * @param array<int, array<string, mixed>> $items
     */
    private function unsplit(int $reservationId, array $items): void
    {
        Database::run($this->pdo, 'UPDATE reservation_items SET part_id = NULL WHERE reservation_id = ?', [$reservationId]);
        $byProduct = [];
        foreach ($items as $id => $item) {
            $byProduct[(int) $item['product_id']][$id] = $item;
        }
        foreach ($byProduct as $rows) {
            if (count($rows) < 2) {
                continue;
            }
            $keepId = min(array_keys($rows));
            $statuses = array_unique(array_map(static fn(array $r): string => (string) $r['progress_status'], $rows));
            $same = count($statuses) === 1;
            Database::run($this->pdo, 'UPDATE reservation_items SET qty = ?, version = version + 1' . ($same ? '' : ', progress_status = \'to_bake\', done_by = NULL, done_by_name = NULL, done_at = NULL') . ' WHERE id = ?', [
                array_sum(array_map(static fn(array $r): int => (int) $r['qty'], $rows)), $keepId,
            ]);
            $others = array_values(array_diff(array_keys($rows), [$keepId]));
            Database::run($this->pdo, 'DELETE FROM reservation_items WHERE id IN (' . Database::placeholders($others) . ')', $others);
        }
    }

    /**
     * @param array<string, mixed> $block
     * @return array<string, mixed>
     */
    private static function auditShape(array $block): array
    {
        $parts = [];
        foreach ($block['parts'] as $p) {
            $parts[] = ['name' => $p['name'], 'dueTime' => $p['dueTime'], 'baker' => $p['baker']['name'] ?? null,
                'items' => array_map(static fn(array $i): string => $i['qty'] . '× ' . $i['name'], $p['items'])];
        }

        return ['parts' => $parts];
    }
}
