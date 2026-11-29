<?php

declare(strict_types=1);

namespace Bakery\Customers;

use Bakery\Audit\AuditLog;
use Bakery\Auth\StaffSession;
use Bakery\Http\ApiError;
use Bakery\Reservations\ReservationRepository;
use Bakery\Support\Clock;
use Bakery\Support\Database;
use Bakery\Support\DatabaseServer;

/**
 * Zákazníci (K01–K09, K15–K17, KM01/KM02): registered customers with order aggregates,
 * the customer detail with metrics and history, the staff note and block/unblock.
 * Orders = non-cancelled reservations; Utraceno = their sum (prices incl. VAT).
 */
final class CustomerAdminService
{
    public const NOTE_MAX = 1000;
    public const HISTORY_PER_PAGE = 10;
    private const STATE_SQL = "CASE WHEN c.anonymised_at IS NOT NULL OR a.closed_at IS NOT NULL THEN 'anonymised'
        WHEN a.blocked_at IS NOT NULL THEN 'blocked' ELSE 'active' END";
    private const SORTS = [
        'last_order' => 's.last_order',
        'spent' => 'spent',
        'orders' => 'orders',
        'name' => 'c.name',
        'registered' => 'a.created_at',
    ];

    public function __construct(private readonly \PDO $pdo, private readonly Clock $clock, private readonly AuditLog $audit) {}

    /**
     * GET /admin/customers?state=&orders=&q=&sort=&dir=&page=&per_page=
     *
     * @param array<string, mixed> $query
     * @return array<string, mixed>
     */
    public function list(array $query): array
    {
        $state = self::pick($query, 'state', ['all', 'active', 'blocked', 'anonymised'], 'all');
        $orders = self::pick($query, 'orders', ['any', 'none', '1-4', '5plus'], 'any');
        $sort = self::pick($query, 'sort', array_keys(self::SORTS), 'last_order');
        $dir = self::pick($query, 'dir', ['asc', 'desc'], $sort === 'name' ? 'asc' : 'desc');
        $perPage = (int) self::pick($query, 'per_page', ['10', '25'], '10');
        $page = max(1, min(10_000, (int) ($query['page'] ?? 1)));
        $q = is_string($query['q'] ?? null) ? mb_substr(trim($query['q']), 0, 100) : '';

        $where = ['1 = 1'];
        $params = [];
        if ($q !== '') {
            $like = '%' . addcslashes($q, '%_\\') . '%';
            $digits = preg_replace('/\D/', '', $q) ?? '';
            // Diacritics-insensitive name/e-mail ("dvorak" finds Dvořák); phone by digits only.
            $ai = DatabaseServer::SEARCH_COLLATION;
            $or = ["c.name COLLATE {$ai} LIKE ?", "a.email COLLATE {$ai} LIKE ?"];
            array_push($params, $like, $like);
            if (strlen($digits) >= 3) {
                $or[] = "REPLACE(c.phone, '+', '') LIKE ?";
                $params[] = '%' . $digits . '%';
            }
            $where[] = '(' . implode(' OR ', $or) . ')';
        }
        $where[] = match ($orders) {
            'none' => 'COALESCE(s.orders, 0) = 0',
            '1-4' => 'COALESCE(s.orders, 0) BETWEEN 1 AND 4',
            '5plus' => 'COALESCE(s.orders, 0) >= 5',
            default => '1 = 1',
        };
        $from = 'FROM customer_accounts a
            JOIN customers c ON c.id = a.customer_id
            LEFT JOIN (
                SELECT r.customer_id, SUM(r.status <> \'cancelled\') AS orders,
                    SUM(CASE WHEN r.status <> \'cancelled\' THEN r.total_czk ELSE 0 END) AS spent,
                    MAX(r.created_at) AS last_order
                FROM reservations r JOIN customer_accounts ra ON ra.customer_id = r.customer_id
                GROUP BY r.customer_id
            ) s ON s.customer_id = c.id
            WHERE ' . implode(' AND ', $where);

        // Tab counts follow the search and the order filter, not the tab itself.
        $counts = ['all' => 0, 'active' => 0, 'blocked' => 0, 'anonymised' => 0];
        foreach (Database::all($this->pdo, 'SELECT ' . self::STATE_SQL . ' AS state, COUNT(*) AS n ' . $from . ' GROUP BY state', $params) as $c) {
            $counts[(string) $c['state']] = (int) $c['n'];
            $counts['all'] += (int) $c['n'];
        }
        $stateWhere = $state === 'all' ? '' : ' AND ' . self::STATE_SQL . ' = ' . $this->pdo->quote($state);
        $total = $counts[$state];
        $order = self::SORTS[$sort];
        $nulls = $sort === 'last_order' ? 's.last_order IS NULL, ' : '';
        $rows = Database::all($this->pdo, 'SELECT c.id, c.name, a.email, c.phone, a.created_at AS registered_at, ' . self::STATE_SQL . ' AS state,
                COALESCE(s.orders, 0) AS orders, COALESCE(s.spent, 0) AS spent, s.last_order
            ' . $from . $stateWhere . " ORDER BY {$nulls}{$order} " . strtoupper($dir) . ', c.id ' . strtoupper($dir)
            . ' LIMIT ' . $perPage . ' OFFSET ' . (($page - 1) * $perPage), $params);

        return [
            'customers' => array_map(fn(array $r): array => [
                'id' => (int) $r['id'],
                'name' => $r['name'],
                'initials' => self::initials((string) $r['name'], $r['state'] === 'anonymised'),
                'email' => $r['state'] === 'anonymised' ? null : $r['email'],
                'phone' => $r['phone'],
                'orders' => (int) $r['orders'],
                'spentCzk' => (int) $r['spent'],
                'lastOrderAt' => self::iso($r['last_order']),
                'registeredAt' => self::iso($r['registered_at']),
                'state' => $r['state'],
            ], $rows),
            'counts' => $counts,
            'total' => $total,
            'page' => $page,
            'perPage' => $perPage,
            'hasMore' => $page * $perPage < $total,
            'filters' => ['state' => $state, 'orders' => $orders, 'q' => $q, 'sort' => $sort, 'dir' => $dir],
        ];
    }

    /** @return array<string, mixed> K08 detail (also for guests without an account, Q23). */
    public function detail(int $id): array
    {
        $c = $this->customer($id);
        $account = Database::run($this->pdo, 'SELECT a.id, a.email, a.email_verified_at, a.last_login_at, a.blocked_at, a.closed_at, a.created_at, u.name AS blocked_by
            FROM customer_accounts a LEFT JOIN staff_users u ON u.id = a.blocked_by WHERE a.customer_id = ?', [$id])->fetch();
        $address = is_array($account) ? Database::run($this->pdo, 'SELECT street, city, postcode, note FROM customer_addresses WHERE account_id = ? ORDER BY is_default DESC, id LIMIT 1', [$account['id']])->fetch() : false;
        $m = Database::run($this->pdo, 'SELECT SUM(status <> \'cancelled\') AS orders, SUM(status = \'cancelled\') AS cancelled,
                COALESCE(SUM(CASE WHEN status <> \'cancelled\' THEN total_czk END), 0) AS spent
            FROM reservations WHERE customer_id = ?', [$id])->fetch();
        $m = is_array($m) ? $m : [];
        $last = Database::run($this->pdo, 'SELECT id, number, created_at, pickup_date, status FROM reservations WHERE customer_id = ? ORDER BY created_at DESC, id DESC LIMIT 1', [$id])->fetch();
        $orders = (int) ($m['orders'] ?? 0);
        $spent = (int) ($m['spent'] ?? 0);
        $anonymised = $c['anonymised_at'] !== null || (is_array($account) && $account['closed_at'] !== null);
        $state = $anonymised ? 'anonymised' : (is_array($account) && $account['blocked_at'] !== null ? 'blocked' : 'active');

        return [
            'id' => (int) $c['id'],
            'number' => (int) $c['id'],
            'name' => $c['name'],
            'initials' => self::initials((string) $c['name'], $anonymised),
            'email' => $c['email'] ?? (is_array($account) && !$anonymised ? $account['email'] : null),
            'phone' => $c['phone'],
            'address' => is_array($address) ? [
                'street' => $address['street'], 'city' => $address['city'], 'postcode' => $address['postcode'], 'note' => $address['note'],
            ] : null,
            'state' => $state,
            'account' => is_array($account) ? [
                'createdAt' => self::iso($account['created_at']),
                'lastLoginAt' => self::iso($account['last_login_at']),
                'emailVerified' => $account['email_verified_at'] !== null,
                'blockedAt' => self::iso($account['blocked_at']),
                'blockedBy' => $account['blocked_by'],
            ] : null,
            'anonymisedAt' => self::iso($c['anonymised_at']),
            'customerSince' => self::iso($c['created_at']),
            'staffNote' => $c['staff_note'],
            'metrics' => [
                'orders' => $orders,
                'cancelled' => (int) ($m['cancelled'] ?? 0),
                'spentCzk' => $spent,
                'averageCzk' => $orders > 0 ? (int) round($spent / $orders) : 0,
                'lastOrder' => is_array($last) ? [
                    'id' => (int) $last['id'],
                    'number' => (int) $last['number'],
                    'createdAt' => self::iso($last['created_at']),
                    'pickupDate' => $last['pickup_date'],
                    'status' => $last['status'],
                ] : null,
            ],
            // GDPR "Smazat úplně" only without any order (also cancelled ones).
            'canDelete' => $this->orderCount($id) === 0,
        ];
    }

    /** @return array<string, mixed> order history, newest pickup day first */
    public function orders(int $id, int $page): array
    {
        $this->customer($id);
        $page = max(1, min(10_000, $page));
        $total = (int) Database::run($this->pdo, 'SELECT COUNT(*) FROM reservations WHERE customer_id = ?', [$id])->fetchColumn();
        $rows = Database::all($this->pdo, 'SELECT id, number, pickup_date, window_start, window_end, channel, fulfilment, total_czk, item_count, status, created_at
            FROM reservations WHERE customer_id = ? ORDER BY pickup_date DESC, id DESC LIMIT ' . self::HISTORY_PER_PAGE . ' OFFSET ' . (($page - 1) * self::HISTORY_PER_PAGE), [$id]);
        $items = [];
        if ($rows !== []) {
            $ids = array_map(static fn(array $r): int => (int) $r['id'], $rows);
            foreach (Database::all($this->pdo, 'SELECT reservation_id, product_name_snapshot, qty FROM reservation_items WHERE reservation_id IN (' . Database::placeholders($ids) . ') ORDER BY id', $ids) as $i) {
                $items[(int) $i['reservation_id']][] = $i['qty'] . "\u{00A0}× " . $i['product_name_snapshot'];
            }
        }

        return [
            'orders' => array_map(static fn(array $r): array => [
                'id' => (int) $r['id'],
                'number' => (int) $r['number'],
                'pickupDate' => $r['pickup_date'],
                'window' => ['start' => substr((string) $r['window_start'], 0, 5), 'end' => substr((string) $r['window_end'], 0, 5)],
                'channel' => $r['channel'],
                'fulfilment' => $r['fulfilment'],
                'itemsSummary' => implode(', ', $items[(int) $r['id']] ?? []),
                'pieces' => (int) $r['item_count'],
                'totalCzk' => (int) $r['total_czk'],
                'status' => $r['status'],
                'createdAt' => self::iso($r['created_at']),
            ], $rows),
            'total' => $total,
            'page' => $page,
            'perPage' => self::HISTORY_PER_PAGE,
            'hasMore' => $page * self::HISTORY_PER_PAGE < $total,
        ];
    }

    /** @param array<string, mixed> $body PATCH {staff_note} */
    public function updateNote(int $id, array $body, StaffSession $me, string $ip): void
    {
        $raw = $body['staff_note'] ?? $body['staffNote'] ?? null;
        if ($raw !== null && !is_string($raw)) {
            throw ApiError::validation(['staff_note' => 'Poznámka je text.']);
        }
        $note = $raw === null ? '' : trim(str_replace("\r\n", "\n", $raw));
        if (mb_strlen($note) > self::NOTE_MAX) {
            throw ApiError::validation(['staff_note' => 'Poznámka může mít nejvýše ' . self::NOTE_MAX . ' znaků.']);
        }
        Database::transaction($this->pdo, function () use ($id, $note, $me, $ip): void {
            $c = $this->customer($id, true);
            if ($c['anonymised_at'] !== null) {
                throw new ApiError(409, 'anonymised', 'Zákazník je anonymizovaný.');
            }
            Database::run($this->pdo, 'UPDATE customers SET staff_note = ?, updated_at = ? WHERE id = ?', [$note === '' ? null : $note, $this->clock->nowDb(), $id]);
            // The note itself stays out of the audit log (personal data); only that it changed.
            $this->audit->record($me->userId, 'customer.note', 'customer', $id, null, ['length' => mb_strlen($note)], $ip);
        });
    }

    /**
     * Block (K09): the customer can't sign in (sessions revoked) or reserve on the web, also
     * not as a guest with that e-mail; confirmed reservations stay. Unblock is also the undo.
     */
    public function setBlocked(int $id, bool $blocked, StaffSession $me, string $ip): void
    {
        Database::transaction($this->pdo, function () use ($id, $blocked, $me, $ip): void {
            $c = $this->customer($id, true);
            $account = Database::run($this->pdo, 'SELECT id, blocked_at, closed_at FROM customer_accounts WHERE customer_id = ? FOR UPDATE', [$id])->fetch();
            if (!is_array($account)) {
                throw new ApiError(409, 'no_account', 'Zákazník nemá účet, není co blokovat.');
            }
            if ($c['anonymised_at'] !== null || $account['closed_at'] !== null) {
                throw new ApiError(409, 'anonymised', 'Zákazník je anonymizovaný.');
            }
            if ($blocked === ($account['blocked_at'] !== null)) {
                return;
            }
            $now = $this->clock->nowDb();
            if ($blocked) {
                Database::run($this->pdo, 'UPDATE customer_accounts SET blocked_at = ?, blocked_by = ?, updated_at = ? WHERE id = ?', [$now, $me->userId, $now, $account['id']]);
                Database::run($this->pdo, 'DELETE FROM customer_sessions WHERE account_id = ?', [$account['id']]);
            } else {
                Database::run($this->pdo, 'UPDATE customer_accounts SET blocked_at = NULL, blocked_by = NULL, updated_at = ? WHERE id = ?', [$now, $account['id']]);
            }
            $this->audit->record($me->userId, $blocked ? 'customer.block' : 'customer.unblock', 'customer', $id, null, null, $ip);
        });
    }

    public function orderCount(int $id): int
    {
        return (int) Database::run($this->pdo, 'SELECT COUNT(*) FROM reservations WHERE customer_id = ?', [$id])->fetchColumn();
    }

    /** @return array<string, mixed> */
    public function customer(int $id, bool $lock = false): array
    {
        $c = Database::run($this->pdo, 'SELECT id, name, email, phone, staff_note, anonymised_at, created_at FROM customers WHERE id = ?' . ($lock ? ' FOR UPDATE' : ''), [$id])->fetch();
        if (!is_array($c)) {
            throw new ApiError(404, 'not_found', 'Zákazník nenalezen.');
        }

        return $c;
    }

    public static function initials(string $name, bool $anonymised = false): string
    {
        if ($anonymised) {
            return 'AZ';
        }
        $parts = preg_split('/\s+/u', trim($name)) ?: [];
        $parts = array_values(array_filter($parts, static fn(string $p): bool => $p !== ''));
        if ($parts === []) {
            return '?';
        }
        $first = mb_strtoupper(mb_substr($parts[0], 0, 1));

        return count($parts) > 1 ? $first . mb_strtoupper(mb_substr($parts[count($parts) - 1], 0, 1)) : $first;
    }

    /**
     * @param array<string, mixed> $query
     * @param list<string> $allowed
     */
    private static function pick(array $query, string $key, array $allowed, string $default): string
    {
        $value = $query[$key] ?? null;
        if ($value === null || $value === '') {
            return $default;
        }
        if (!is_string($value) || !in_array($value, $allowed, true)) {
            throw ApiError::validation([$key => 'Neplatná hodnota.']);
        }

        return $value;
    }

    private static function iso(mixed $value): ?string
    {
        return ReservationRepository::iso($value === null ? null : (string) $value);
    }
}
