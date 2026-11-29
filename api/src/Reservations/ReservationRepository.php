<?php

declare(strict_types=1);

namespace Bakery\Reservations;

use Bakery\Http\ApiError;
use Bakery\Pickup\PickupCalendar;
use Bakery\Support\Clock;
use Bakery\Support\Database;

/**
 * Reads reservations with items and history (no N+1: one query per kind).
 *
 * @phpstan-type Row array<string, mixed>
 */
final class ReservationRepository
{
    public const NUMBER_OFFSET = 2400;

    public function __construct(private readonly \PDO $pdo) {}

    /** @return Row */
    public function get(int $id, bool $forUpdate = false): array
    {
        $row = Database::run($this->pdo, 'SELECT * FROM reservations WHERE id = ?' . ($forUpdate ? ' FOR UPDATE' : ''), [$id])->fetch();
        if (!is_array($row)) {
            throw new ApiError(404, 'not_found', 'Rezervace nenalezena.');
        }

        return $row;
    }

    /** @return Row|null */
    public function findByNumber(int $number, bool $forUpdate = false): ?array
    {
        $row = Database::run($this->pdo, 'SELECT * FROM reservations WHERE number = ?' . ($forUpdate ? ' FOR UPDATE' : ''), [$number])->fetch();

        return is_array($row) ? $row : null;
    }

    /**
     * A reservation of a signed-in customer: made under the account's customer or with the
     * account's e-mail (Q11, phone orders included). Others' numbers answer like unknown ones.
     *
     * @return Row|null
     */
    public function findOwned(int $number, int $customerId, string $email, bool $forUpdate = false): ?array
    {
        $row = Database::run($this->pdo, 'SELECT * FROM reservations WHERE number = ? AND (customer_id = ? OR customer_email = ?)'
            . ($forUpdate ? ' FOR UPDATE' : ''), [$number, $customerId, $email])->fetch();

        return is_array($row) ? $row : null;
    }

    /**
     * Order lines per product. A line split into two production parts (phase 5, Q16) is two
     * rows of the same product; customers, e-mails, edits and stock see it as one line.
     *
     * @param list<int> $ids
     * @return array<int, list<array{productId: int, name: string, unitPriceCzk: int, qty: int, lineTotalCzk: int}>>
     */
    public function items(array $ids): array
    {
        if ($ids === []) {
            return [];
        }
        $out = array_fill_keys($ids, []);
        $rows = Database::all($this->pdo, 'SELECT reservation_id, product_id, MIN(product_name_snapshot) AS product_name_snapshot,
                MIN(unit_price_snapshot) AS unit_price_snapshot, SUM(qty) AS qty, MIN(id) AS first_id
            FROM reservation_items WHERE reservation_id IN (' . Database::placeholders($ids) . ')
            GROUP BY reservation_id, product_id ORDER BY reservation_id, first_id', $ids);
        foreach ($rows as $r) {
            $out[(int) $r['reservation_id']][] = [
                'productId' => (int) $r['product_id'],
                'name' => (string) $r['product_name_snapshot'],
                'unitPriceCzk' => (int) $r['unit_price_snapshot'],
                'qty' => (int) $r['qty'],
                'lineTotalCzk' => (int) $r['unit_price_snapshot'] * (int) $r['qty'],
            ];
        }

        return $out;
    }

    /** @return list<array<string, mixed>> */
    public function history(int $id): array
    {
        $rows = Database::all($this->pdo, 'SELECT h.id, h.from_status, h.to_status, h.action, h.actor, h.note, h.created_at, s.name AS staff_name
            FROM reservation_status_history h LEFT JOIN staff_users s ON s.id = h.staff_user_id
            WHERE h.reservation_id = ? ORDER BY h.id', [$id]);

        return array_map(static fn(array $h): array => [
            'id' => (int) $h['id'],
            'from' => $h['from_status'],
            'to' => $h['to_status'],
            'action' => $h['action'],
            'actor' => $h['actor'],
            'staffName' => $h['staff_name'],
            'note' => $h['note'],
            'at' => self::iso((string) $h['created_at']),
        ], $rows);
    }

    public function addHistory(int $id, ?string $from, string $to, string $action, string $actor, ?int $staffId, ?string $note, string $nowDb): void
    {
        Database::run($this->pdo, 'INSERT INTO reservation_status_history (reservation_id, from_status, to_status, action, actor, staff_user_id, note, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [$id, $from, $to, $action, $actor, $staffId, $note, $nowDb]);
    }

    /** UTC DB datetime → ISO 8601 in Europe/Prague. */
    public static function iso(?string $utc): ?string
    {
        if ($utc === null) {
            return null;
        }

        return (new \DateTimeImmutable($utc, new \DateTimeZone('UTC')))->setTimezone(PickupCalendar::tz())->format(DATE_ATOM);
    }

    public static function utc(?string $db): ?\DateTimeImmutable
    {
        return $db === null ? null : new \DateTimeImmutable($db, new \DateTimeZone('UTC'));
    }

    /**
     * allowed | deadline_passed | disabled | cancelled | picked_up (for the customer's panel).
     *
     * @param Row $row
     */
    public static function cancelState(array $row, bool $selfCancelEnabled, Clock $clock): string
    {
        return match (true) {
            $row['status'] === 'cancelled' => 'cancelled',
            $row['status'] === 'picked_up' => 'picked_up',
            // Once baking has started the customer calls instead (staff can still cancel).
            in_array($row['status'], ['in_production', 'ready'], true) => 'deadline_passed',
            !$selfCancelEnabled || $row['cancel_until'] === null => 'disabled',
            $clock->now() >= self::utc((string) $row['cancel_until']) => 'deadline_passed',
            default => 'allowed',
        };
    }

    /**
     * @param Row $row
     * @param list<array<string, mixed>> $items
     * @return array<string, mixed>
     */
    public static function adminView(array $row, array $items): array
    {
        return [
            'id' => (int) $row['id'],
            'number' => (int) $row['number'],
            'status' => $row['status'],
            'displayStatus' => self::displayStatus($row),
            'channel' => $row['channel'],
            'fulfilment' => $row['fulfilment'],
            'pickupDate' => $row['pickup_date'],
            // A delivery has no pickup window (id null): start/end are its delivery slot.
            'window' => ['id' => $row['window_id'] === null ? null : (int) $row['window_id'], 'start' => substr((string) $row['window_start'], 0, 5), 'end' => substr((string) $row['window_end'], 0, 5)],
            // A walk-in sale (channel store) has no customer: id null, name «Prodej na prodejně».
            'customer' => [
                'id' => $row['customer_id'] === null ? null : (int) $row['customer_id'],
                'name' => $row['customer_name'],
                'email' => $row['customer_email'],
                'phone' => $row['customer_phone'],
            ],
            'items' => $items,
            'pieces' => (int) $row['item_count'],
            'totalCzk' => (int) $row['total_czk'],
            'note' => $row['note'],
            'cancelUntil' => self::iso($row['cancel_until'] === null ? null : (string) $row['cancel_until']),
            'cancelledAt' => self::iso($row['cancelled_at'] === null ? null : (string) $row['cancelled_at']),
            'cancelSource' => $row['cancel_source'],
            'cancelReason' => $row['cancel_reason'],
            'createdById' => $row['created_by'] === null ? null : (int) $row['created_by'],
            'createdAt' => self::iso((string) $row['created_at']),
            'updatedAt' => self::iso($row['updated_at'] === null ? null : (string) $row['updated_at']),
        ];
    }

    /**
     * Status for badges and filters: Nevyzvednutá (no_show) is stored as cancelled with
     * cancel_source no_show (Statistiky count it as a cancellation), shown on its own.
     * A walk-in sale is stored as picked_up and shown as «Prodáno» (sold).
     *
     * @param Row $row
     */
    public static function displayStatus(array $row): string
    {
        return match (true) {
            $row['status'] === 'cancelled' && $row['cancel_source'] === 'no_show' => 'no_show',
            $row['status'] === 'picked_up' && ($row['channel'] ?? null) === 'store' => 'sold',
            default => (string) $row['status'],
        };
    }

    /** @return array<string, int> */
    public static function emptyCounts(): array
    {
        return ['new' => 0, 'confirmed' => 0, 'in_production' => 0, 'ready' => 0, 'picked_up' => 0, 'cancelled' => 0, 'no_show' => 0, 'sold' => 0];
    }

    /**
     * Admin list (R01–R05): a day or a week, optional search and status. Max 500 rows.
     *
     * @return array{from: string, to: string, reservations: list<array<string, mixed>>, counts: array<string, int>}
     */
    public function search(\DateTimeImmutable $from, \DateTimeImmutable $to, string $q, ?string $status): array
    {
        $where = 'pickup_date BETWEEN ? AND ?';
        $params = [$from->format('Y-m-d'), $to->format('Y-m-d')];
        if ($q !== '') {
            $like = '%' . addcslashes($q, '%_\\') . '%';
            $digits = preg_replace('/\D/', '', $q) ?? '';
            $where .= ' AND (number = ? OR customer_name LIKE ? OR customer_email LIKE ?' . ($digits !== '' && strlen($digits) >= 3 ? ' OR customer_phone LIKE ?' : '') . ')';
            array_push($params, ctype_digit($q) ? (int) $q : 0, $like, $like);
            if ($digits !== '' && strlen($digits) >= 3) {
                $params[] = '%' . $digits . '%';
            }
        }
        $counts = self::emptyCounts();
        $sources = ['web' => 0, 'phone' => 0, 'store' => 0];
        foreach (Database::all($this->pdo, "SELECT status, channel, cancel_source, COUNT(*) AS n FROM reservations
                WHERE {$where} GROUP BY status, channel, cancel_source", $params) as $c) {
            $counts[self::displayStatus($c)] += (int) $c['n'];
            $sources[(string) $c['channel']] += (int) $c['n'];
        }
        if ($status === 'sold') {
            $where .= " AND status = 'picked_up' AND channel = 'store'";
        } elseif ($status === 'picked_up') {
            $where .= " AND status = 'picked_up' AND channel <> 'store'";
        } elseif ($status === 'no_show') {
            $where .= " AND status = 'cancelled' AND cancel_source = 'no_show'";
        } elseif ($status === 'cancelled') {
            $where .= " AND status = 'cancelled' AND (cancel_source IS NULL OR cancel_source <> 'no_show')";
        } elseif ($status !== null) {
            $where .= ' AND status = ?';
            $params[] = $status;
        }
        $rows = Database::all($this->pdo, "SELECT * FROM reservations WHERE {$where} ORDER BY pickup_date, window_start, number LIMIT 500", $params);
        $items = $this->items(array_map(static fn(array $r): int => (int) $r['id'], $rows));

        return [
            'from' => $from->format('Y-m-d'),
            'to' => $to->format('Y-m-d'),
            'reservations' => array_map(static fn(array $r): array => self::adminView($r, $items[(int) $r['id']] ?? []), $rows),
            'counts' => $counts + ['total' => array_sum($counts)],
            // «Zdroj» filter (X08): Web · Telefon · Prodejna, every status.
            'sources' => $sources,
        ];
    }

    /**
     * All reservations of a customer (newest pickup day first, max 500), in the admin list shape.
     *
     * @return array{from: string|null, to: string|null, customerId: int, reservations: list<array<string, mixed>>, counts: array<string, int>}
     */
    public function forCustomer(int $customerId): array
    {
        $rows = Database::all($this->pdo, 'SELECT * FROM reservations WHERE customer_id = ? ORDER BY pickup_date DESC, window_start DESC, number DESC LIMIT 500', [$customerId]);
        $items = $this->items(array_map(static fn(array $r): int => (int) $r['id'], $rows));
        $counts = self::emptyCounts();
        foreach ($rows as $r) {
            $counts[self::displayStatus($r)]++;
        }
        $dates = array_map(static fn(array $r): string => (string) $r['pickup_date'], $rows);

        return [
            'from' => $dates === [] ? null : min($dates),
            'to' => $dates === [] ? null : max($dates),
            'customerId' => $customerId,
            'reservations' => array_map(static fn(array $r): array => self::adminView($r, $items[(int) $r['id']] ?? []), $rows),
            'counts' => $counts + ['total' => array_sum($counts)],
        ];
    }
}
