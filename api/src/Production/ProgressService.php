<?php

declare(strict_types=1);

namespace Bakery\Production;

use Bakery\Http\ApiError;
use Bakery\Reservations\ReservationRepository;
use Bakery\Support\Clock;
use Bakery\Support\Database;

/**
 * Item ticks (K upečení → Upečeno → Zabaleno) from the workshop app and the admin.
 *
 * Idempotent: every workshop event carries a client_event_id. The first time it is seen it
 * is applied (or refused as a conflict) and stored; any replay of the same id returns the
 * stored outcome and changes nothing, so an offline queue can be sent again and again.
 *
 * Conflicts (T07/TM10, the row turns red with «Označit znovu»):
 * - qty_changed: the event's expected_version is not the item's version (staff changed the
 *   quantity, or split the line, after the device loaded it),
 * - item_removed: the item is no longer in the order,
 * - order_closed: the order was handed over, cancelled or marked Nevyzvednutá.
 * The device then reloads the order and sends a new event with the new version.
 *
 * Actions: baked (to_bake → baked), packed (→ packed; the checkbox), undo (reverts the
 * latest not yet reverted step of this item at its current version: «Vrátit» in the toast),
 * set (admin and parts: straight to a status). A step that is already the item's state is
 * accepted without a change (a second tablet ticking the same item is not an error).
 * Each event runs in its own transaction, in the order sent; the order row is locked first,
 * then the item, so the order status follows in the same transaction (OrderStatusSync).
 */
final class ProgressService
{
    public const MAX_BATCH = 100;
    public const ACTIONS = ['baked', 'packed', 'undo'];
    public const STATUSES = ['to_bake', 'baked', 'packed'];
    private const CONFLICT_MESSAGES = [
        'qty_changed' => 'Prodejna mezitím změnila tuto položku. Zkontrolujte množství a označte ji znovu.',
        'item_removed' => 'Položka už v objednávce není.',
        'order_closed' => 'Objednávka je mezitím vydaná nebo zrušená.',
    ];

    public function __construct(
        private readonly \PDO $pdo,
        private readonly Clock $clock,
        private readonly ReservationRepository $repo,
        private readonly OrderStatusSync $sync,
    ) {}

    /**
     * POST /workshop/ticks {events: [{clientEventId, itemId, action, expectedVersion, bakerId?, clientTime?}]}.
     *
     * @param array<string, mixed> $body
     * @return list<array<string, mixed>> one result per event, in the order sent
     */
    public function applyBatch(array $body, ProgressActor $actor): array
    {
        $events = $body['events'] ?? null;
        if (!is_array($events) || !array_is_list($events) || $events === []) {
            throw ApiError::validation(['events' => 'Pošlete seznam změn.']);
        }
        if (count($events) > self::MAX_BATCH) {
            throw ApiError::validation(['events' => 'Nejvýše ' . self::MAX_BATCH . ' změn najednou.']);
        }
        $results = [];
        foreach ($events as $raw) {
            $event = is_array($raw) ? $this->parseEvent($raw) : ['error' => 'Změna musí být objekt.', 'clientEventId' => null, 'itemId' => null];
            if (isset($event['error'])) {
                $results[] = ['clientEventId' => $event['clientEventId'], 'itemId' => $event['itemId'], 'result' => 'invalid',
                    'code' => 'validation_failed', 'message' => $event['error'], 'replayed' => false, 'item' => null, 'order' => null];
                continue;
            }
            $results[] = $this->apply($event, $actor);
        }

        return $results;
    }

    /**
     * POST /admin/items/{id}/status {status, expectedVersion?, bakerId?} (V01 item rows).
     *
     * @param array<string, mixed> $body
     * @return array<string, mixed> the result (409 on a conflict)
     */
    public function setByStaff(int $itemId, array $body, ProgressActor $actor): array
    {
        $status = $body['status'] ?? null;
        $fields = [];
        if (!is_string($status) || !in_array($status, self::STATUSES, true)) {
            $fields['status'] = 'Stav je to_bake, baked nebo packed.';
        }
        $expected = $body['expectedVersion'] ?? null;
        if ($expected !== null && (!is_int($expected) || $expected < 1)) {
            $fields['expectedVersion'] = 'Verze je kladné celé číslo.';
        }
        $baker = $body['bakerId'] ?? null;
        if ($baker !== null && (!is_int($baker) || $baker < 1)) {
            $fields['bakerId'] = 'Neplatný pekař.';
        }
        if ($fields !== []) {
            throw ApiError::validation($fields);
        }
        \assert(is_string($status));
        $result = $this->apply([
            'clientEventId' => null, 'itemId' => $itemId, 'action' => 'set', 'to' => $status,
            'expectedVersion' => $expected, 'bakerId' => $baker, 'clientTime' => null,
        ], $actor);
        if ($result['result'] === 'conflict') {
            $status = $result['code'] === 'item_removed' ? 404 : 409;
            throw new ApiError($status, (string) $result['code'], (string) $result['message'], [], ['item' => $result['item'], 'order' => $result['order']]);
        }

        return $result;
    }

    /**
     * «Část je hotová» / «Vrátit do výroby» (V01, T04): every item of the part → packed, or
     * back to K upečení. With clientEventId each item's event id is "<clientEventId>:<itemId>",
     * so a replayed part action is idempotent too; expectedVersions {itemId: version} adds the
     * conflict check per item.
     *
     * @param array<string, mixed> $body
     * @return array{part: array<string, mixed>, results: list<array<string, mixed>>}
     */
    public function partAction(int $partId, string $action, array $body, ProgressActor $actor): array
    {
        $prefix = $body['clientEventId'] ?? null;
        if ($prefix !== null && (!is_string($prefix) || preg_match('/^[A-Za-z0-9_.-]{8,48}$/', $prefix) !== 1)) {
            throw ApiError::validation(['clientEventId' => 'ID události má 8 až 48 znaků (písmena, číslice, - _ .).']);
        }
        $versions = $body['expectedVersions'] ?? [];
        if (!is_array($versions)) {
            throw ApiError::validation(['expectedVersions' => 'Pošlete {id položky: verze}.']);
        }
        $baker = $body['bakerId'] ?? null;
        if ($baker !== null && (!is_int($baker) || $baker < 1)) {
            throw ApiError::validation(['bakerId' => 'Neplatný pekař.']);
        }
        $part = Database::run($this->pdo, 'SELECT id, reservation_id FROM order_parts WHERE id = ?', [$partId])->fetch();
        if (!is_array($part)) {
            throw new ApiError(404, 'not_found', 'Část objednávky nenalezena.');
        }
        $itemIds = array_map('intval', Database::run($this->pdo, 'SELECT id FROM reservation_items WHERE part_id = ? ORDER BY id', [$partId])->fetchAll(\PDO::FETCH_COLUMN));
        $results = [];
        foreach ($itemIds as $itemId) {
            $expected = $versions[(string) $itemId] ?? $versions[$itemId] ?? null;
            $results[] = $this->apply([
                'clientEventId' => is_string($prefix) ? $prefix . ':' . $itemId : null,
                'itemId' => $itemId,
                'action' => 'set',
                'to' => $action === 'done' ? 'packed' : 'to_bake',
                'expectedVersion' => is_int($expected) ? $expected : null,
                'bakerId' => $baker,
                'clientTime' => null,
            ], $actor);
        }
        $repo = new ProductionRepository($this->pdo);
        $items = array_values(array_filter($repo->items([(int) $part['reservation_id']])[(int) $part['reservation_id']], static fn(array $i): bool => $i['partId'] === $partId));

        return ['part' => ['id' => $partId, 'items' => $items, 'progress' => ProductionRepository::progress($items)], 'results' => $results];
    }

    /**
     * @param array<string, mixed> $raw
     * @return array<string, mixed>
     */
    private function parseEvent(array $raw): array
    {
        $id = $raw['clientEventId'] ?? null;
        $item = $raw['itemId'] ?? null;
        $base = ['clientEventId' => is_string($id) ? $id : null, 'itemId' => is_int($item) ? $item : null];
        if (!is_string($id) || preg_match('/^[A-Za-z0-9_.:-]{8,64}$/', $id) !== 1) {
            return $base + ['error' => 'clientEventId má 8 až 64 znaků (písmena, číslice, - _ . :).'];
        }
        if (!is_int($item) || $item < 1) {
            return $base + ['error' => 'Chybí položka (itemId).'];
        }
        $action = $raw['action'] ?? null;
        if (!is_string($action) || !in_array($action, self::ACTIONS, true)) {
            return $base + ['error' => 'Akce je baked, packed nebo undo.'];
        }
        $expected = $raw['expectedVersion'] ?? null;
        if (!is_int($expected) || $expected < 1) {
            return $base + ['error' => 'Chybí verze položky (expectedVersion).'];
        }
        $baker = $raw['bakerId'] ?? null;
        if ($baker !== null && (!is_int($baker) || $baker < 1)) {
            return $base + ['error' => 'Neplatný pekař.'];
        }
        $clientTime = null;
        if (is_string($raw['clientTime'] ?? null)) {
            try {
                $clientTime = (new \DateTimeImmutable($raw['clientTime']))->setTimezone(new \DateTimeZone('UTC'))->format(Clock::DB_FORMAT);
            } catch (\Exception) {
                $clientTime = null; // informative only, never decides anything
            }
        }

        return $base + ['action' => $action, 'to' => null, 'expectedVersion' => $expected, 'bakerId' => $baker, 'clientTime' => $clientTime];
    }

    /**
     * @param array<string, mixed> $e parsed event
     * @return array<string, mixed>
     */
    private function apply(array $e, ProgressActor $actor): array
    {
        try {
            return Database::retryingTransaction($this->pdo, fn(): array => $this->applyLocked($e, $actor));
        } catch (\PDOException $ex) {
            // Two requests carried the same new event id at once: the other one stored it first.
            if ((int) ($ex->errorInfo[1] ?? 0) === 1062 && $e['clientEventId'] !== null) {
                return Database::retryingTransaction($this->pdo, fn(): array => $this->applyLocked($e, $actor));
            }
            throw $ex;
        }
    }

    /**
     * @param array<string, mixed> $e
     * @return array<string, mixed>
     */
    private function applyLocked(array $e, ProgressActor $actor): array
    {
        $itemId = (int) $e['itemId'];
        $reservationId = Database::run($this->pdo, 'SELECT reservation_id FROM reservation_items WHERE id = ?', [$itemId])->fetchColumn();
        $row = $reservationId === false ? null : $this->repo->get((int) $reservationId, true);

        if ($e['clientEventId'] !== null) {
            $previous = Database::run($this->pdo, 'SELECT item_id, action, result, conflict FROM item_progress_events WHERE client_event_id = ? FOR UPDATE', [$e['clientEventId']])->fetch();
            if (is_array($previous)) {
                if ((int) $previous['item_id'] !== $itemId || $previous['action'] !== $e['action']) {
                    return $this->result($e, 'invalid', 'event_id_reused', 'Toto ID události už patří jiné změně.', false, $row);
                }

                return $this->result($e, (string) $previous['result'], $previous['conflict'] === null ? null : (string) $previous['conflict'], null, true, $row);
            }
        }

        $baker = $this->baker($e['bakerId']);
        $now = $this->clock->nowDb();
        $item = $row === null ? false : Database::run($this->pdo, 'SELECT * FROM reservation_items WHERE id = ? FOR UPDATE', [$itemId])->fetch();
        if ($row === null || !is_array($item)) {
            $this->storeEvent($e, $actor, $row, null, null, false, 'conflict', 'item_removed', null, $baker, $now);

            return $this->result($e, 'conflict', 'item_removed', null, false, $row);
        }
        $conflict = match (true) {
            !in_array($row['status'], OrderStatusSync::OPEN, true) => 'order_closed',
            $e['expectedVersion'] !== null && $e['expectedVersion'] !== (int) $item['version'] => 'qty_changed',
            default => null,
        };
        if ($conflict !== null) {
            $this->storeEvent($e, $actor, $row, null, null, false, 'conflict', $conflict, (int) $item['version'], $baker, $now);

            return $this->result($e, 'conflict', $conflict, null, false, $row);
        }

        $from = (string) $item['progress_status'];
        $revert = null;
        $to = match ($e['action']) {
            'baked' => $from === 'to_bake' ? 'baked' : $from,
            'packed' => 'packed',
            'set' => (string) $e['to'],
            default => null,
        };
        if ($e['action'] === 'undo') {
            $revert = Database::run($this->pdo, 'SELECT id, from_status FROM item_progress_events WHERE item_id = ? AND applied = 1 AND reverted_at IS NULL
                AND action IN (\'baked\', \'packed\', \'set\') AND item_version = ? ORDER BY id DESC LIMIT 1', [$itemId, (int) $item['version']])->fetch();
            $to = is_array($revert) ? (string) $revert['from_status'] : $from;
        }
        \assert($to !== null);
        $applied = $to !== $from;
        if ($applied) {
            $done = $to !== 'to_bake';
            Database::run($this->pdo, 'UPDATE reservation_items SET progress_status = ?, done_by = ?, done_by_name = ?, done_at = ? WHERE id = ?', [
                $to,
                $done ? ($baker['id'] ?? null) : null,
                $done ? ($baker['name'] ?? null) : null,
                $done ? $now : null,
                $itemId,
            ]);
        }
        $this->storeEvent($e, $actor, $row, $from, $to, $applied, 'ok', null, (int) $item['version'], $baker, $now);
        if (is_array($revert)) {
            Database::run($this->pdo, 'UPDATE item_progress_events SET reverted_at = ? WHERE id = ?', [$now, $revert['id']]);
        }
        if ($applied) {
            $row = $this->sync->sync($row, $actor->staffUserId, $actor->deviceId === null ? null : 'Dílna' . ($baker === null ? '' : ' – ' . $baker['name']));
        }

        return $this->result($e, 'ok', null, null, false, $row);
    }

    /**
     * @param array<string, mixed> $e
     * @param array<string, mixed>|null $row
     * @param array{id: int, name: string}|null $baker
     */
    private function storeEvent(array $e, ProgressActor $actor, ?array $row, ?string $from, ?string $to, bool $applied, string $result, ?string $conflict, ?int $version, ?array $baker, string $now): void
    {
        Database::run($this->pdo, 'INSERT INTO item_progress_events (item_id, reservation_id, action, from_status, to_status, applied, result, conflict,
                item_version, expected_version, baker_id, baker_name, device_id, staff_user_id, client_event_id, client_time, server_time)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
            (int) $e['itemId'], $row === null ? null : (int) $row['id'], $e['action'], $from, $to, (int) $applied, $result, $conflict,
            $version, $e['expectedVersion'], $baker['id'] ?? null, $baker['name'] ?? null, $actor->deviceId, $actor->staffUserId,
            $e['clientEventId'], $e['clientTime'], $now,
        ]);
    }

    /**
     * A baker from the picker (users with role Pekař have a bakers row too). An unknown id
     * (the list changed while the device was offline) is dropped, the tick still counts.
     *
     * @return array{id: int, name: string}|null
     */
    private function baker(mixed $id): ?array
    {
        if (!is_int($id)) {
            return null;
        }
        $b = Database::run($this->pdo, 'SELECT b.id, COALESCE(u.name, b.name) AS name FROM bakers b LEFT JOIN staff_users u ON u.id = b.staff_user_id WHERE b.id = ?', [$id])->fetch();

        return is_array($b) ? ['id' => (int) $b['id'], 'name' => (string) $b['name']] : null;
    }

    /**
     * @param array<string, mixed> $e
     * @param array<string, mixed>|null $row
     * @return array<string, mixed>
     */
    private function result(array $e, string $result, ?string $code, ?string $message, bool $replayed, ?array $row): array
    {
        $item = Database::run($this->pdo, 'SELECT * FROM reservation_items WHERE id = ?', [(int) $e['itemId']])->fetch();
        $order = null;
        if ($row !== null) {
            $id = (int) $row['id'];
            $status = Database::run($this->pdo, 'SELECT status FROM reservations WHERE id = ?', [$id])->fetchColumn();
            $order = [
                'id' => $id,
                'status' => $status,
                'progress' => ProductionRepository::progress((new ProductionRepository($this->pdo))->items([$id])[$id]),
            ];
        }

        return [
            'clientEventId' => $e['clientEventId'],
            'itemId' => (int) $e['itemId'],
            'result' => $result,
            'code' => $code,
            'message' => $message ?? ($code === null ? null : self::CONFLICT_MESSAGES[$code] ?? null),
            'replayed' => $replayed,
            'item' => is_array($item) ? ProductionRepository::itemView($item) : null,
            'order' => $order,
        ];
    }
}
