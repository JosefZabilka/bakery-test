<?php

declare(strict_types=1);

namespace Bakery\StoreSales;

use Bakery\Audit\AuditLog;
use Bakery\Auth\StaffSession;
use Bakery\Catalog\Stock;
use Bakery\Http\ApiError;
use Bakery\Pickup\PickupCalendar;
use Bakery\Reservations\Cart;
use Bakery\Reservations\ReservationRepository;
use Bakery\Support\Clock;
use Bakery\Support\Database;
use Bakery\Support\Idempotency;

/**
 * Prodej na prodejně (T-1104, X01–X06): what a walk-in customer just bought and took away.
 * A sale is a reservation with channel `store`, status picked_up («Prodáno»), no customer
 * and no pickup window (window_start = window_end = time of the sale), so the daily limit,
 * Statistiky and exports see it like any handed-over order.
 *
 * Limits: one daily limit per product covers web + phone + store. A sale that needs more
 * pieces than the limit has left is refused (409 limit_reached) unless the staff confirmed
 * «Prodat N ks nad limit» for that product (`overLimit`); then the day's limit is raised by
 * exactly the missing pieces, so used ≤ limit still holds and the web stays sold out. The
 * raise is kept on the sale (`limit_raised`) and taken back when the sale is voided.
 *
 * Writers lock the product rows in ascending id order, like StockGuard.
 */
final class StoreSaleService
{
    public const RECENT = 3;
    private const SCOPE = 'reservation.store';

    public function __construct(
        private readonly \PDO $pdo,
        private readonly Clock $clock,
        private readonly PickupCalendar $calendar,
        private readonly Stock $stock,
        private readonly ReservationRepository $repo,
        private readonly AuditLog $audit,
        private readonly Idempotency $idempotency,
    ) {}

    /**
     * GET /admin/store-sales: today's products for the tiles (baked today, with limit and
     * what is left), the categories that have any, and the «Dnes na prodejně» summary.
     *
     * @return array<string, mixed>
     */
    public function overview(): array
    {
        $today = $this->calendar->today();
        $rows = Database::all($this->pdo, 'SELECT p.id, p.category_id, c.slug, c.name AS category_name FROM products p
            JOIN product_categories c ON c.id = p.category_id WHERE p.deleted_at IS NULL ORDER BY c.sort, p.sort, p.name');
        $stock = $this->stock->forDay($today, array_map(static fn(array $r): int => (int) $r['id'], $rows));
        $products = [];
        $categories = [];
        foreach ($rows as $r) {
            $s = $stock[(int) $r['id']] ?? null;
            if ($s === null || !$s['baked']) {
                continue;
            }
            $products[] = [
                'id' => $s['id'],
                'name' => $s['name'],
                'priceCzk' => $s['priceCzk'],
                'category' => ['slug' => $r['slug'], 'name' => $r['category_name']],
                'limit' => $s['limit'],
                'used' => $s['reserved'],
                'remaining' => $s['remaining'],
            ];
            $categories[$r['slug']] = ['slug' => $r['slug'], 'name' => $r['category_name']];
        }

        return [
            'date' => $today->format('Y-m-d'),
            'products' => $products,
            'categories' => array_values($categories),
            'today' => $this->summary($today),
            'serverTime' => $this->clock->local()->format(DATE_ATOM),
        ];
    }

    /**
     * «Dnes na prodejně»: count and sum of the day's sales (not voided) and the newest three.
     *
     * @return array{count: int, totalCzk: int, recent: list<array<string, mixed>>}
     */
    public function summary(\DateTimeImmutable $date): array
    {
        $sum = Database::run($this->pdo, "SELECT COUNT(*) AS n, COALESCE(SUM(total_czk), 0) AS total FROM reservations
            WHERE channel = 'store' AND status = 'picked_up' AND pickup_date = ?", [$date->format('Y-m-d')])->fetch();
        $recent = Database::all($this->pdo, "SELECT * FROM reservations WHERE channel = 'store' AND status = 'picked_up' AND pickup_date = ?
            ORDER BY created_at DESC, id DESC LIMIT " . self::RECENT, [$date->format('Y-m-d')]);

        return [
            'count' => (int) ($sum['n'] ?? 0),
            'totalCzk' => (int) ($sum['total'] ?? 0),
            'recent' => $this->views($recent),
        ];
    }

    /**
     * POST /admin/store-sales {items: [{productId, qty}], overLimit?: [{productId, qty}]},
     * Idempotency-Key per sale (a double tap saves once).
     *
     * @param array<string, mixed> $body
     * @return array{status: int, body: array<string, mixed>}
     */
    public function create(array $body, StaffSession $staff, string $ip, ?string $idempotencyKey): array
    {
        [$items, $overLimit] = self::parse($body);

        return Database::retryingTransaction($this->pdo, function () use ($body, $items, $overLimit, $staff, $ip, $idempotencyKey): array {
            if ($idempotencyKey !== null) {
                $prior = $this->idempotency->claim(self::SCOPE, $idempotencyKey, $body);
                if ($prior !== null) {
                    return $prior;
                }
            }
            $local = $this->clock->local();
            $date = $local->setTime(0, 0);
            $now = $this->clock->nowDb();
            [$lines, $raised] = $this->fit($date, $items, $overLimit, null, [], $staff, $ip);
            $time = $local->format('H:i:s');
            Database::run($this->pdo, "INSERT INTO reservations (customer_id, customer_name, customer_email, customer_phone, channel, fulfilment, pickup_date,
                    window_id, window_start, window_end, status, total_czk, item_count, note, limit_raised, created_by, cancel_until, created_at)
                VALUES (NULL, ?, NULL, NULL, 'store', 'pickup', ?, NULL, ?, ?, 'picked_up', ?, ?, NULL, ?, ?, NULL, ?)", [
                'Prodej na prodejně', $date->format('Y-m-d'), $time, $time, self::total($lines), self::pieces($lines),
                $raised === [] ? null : json_encode($raised, JSON_THROW_ON_ERROR), $staff->userId, $now,
            ]);
            $id = (int) $this->pdo->lastInsertId();
            Database::run($this->pdo, 'UPDATE reservations SET number = ? WHERE id = ?', [$id + ReservationRepository::NUMBER_OFFSET, $id]);
            $this->insertLines($id, $lines);
            $this->repo->addHistory($id, null, 'picked_up', 'store_sale', 'staff', $staff->userId, null, $now);
            $sale = $this->get($id);
            $this->audit->record($staff->userId, 'store_sale.create', 'reservation', $id, null, $sale, $ip);

            $response = ['status' => 201, 'body' => ['sale' => $sale, 'today' => $this->summary($date)]];
            if ($idempotencyKey !== null) {
                $this->idempotency->store(self::SCOPE, $idempotencyKey, $response['status'], $response['body']);
            }

            return $response;
        });
    }

    /**
     * PUT /admin/store-sales/{id} («Upravit prodej»): replaces the lines of a sale that is
     * not voided. Pieces of the sale itself don't count against the limit; its old raise is
     * taken back first and raised again only if the new lines need it.
     *
     * @param array<string, mixed> $body
     * @return array<string, mixed>
     */
    public function update(int $id, array $body, StaffSession $staff, string $ip): array
    {
        [$items, $overLimit] = self::parse($body);

        return Database::retryingTransaction($this->pdo, function () use ($id, $items, $overLimit, $staff, $ip): array {
            $row = $this->saleRow($id);
            if ($row['status'] !== 'picked_up') {
                throw new ApiError(409, 'not_editable', 'Stornovaný prodej nejde upravit.');
            }
            $before = $this->get($id);
            $date = PickupCalendar::parseDate((string) $row['pickup_date']);
            $old = self::raisedOf($row);
            $oldIds = array_map('intval', array_keys($old));
            $oldIds = array_values(array_unique([...$oldIds, ...array_column($this->repo->items([$id])[$id], 'productId')]));
            [$lines, $raised] = $this->fit($date, $items, $overLimit, $id, $oldIds, $staff, $ip, $old);
            Database::run($this->pdo, 'DELETE FROM reservation_items WHERE reservation_id = ?', [$id]);
            $this->insertLines($id, $lines);
            Database::run($this->pdo, 'UPDATE reservations SET total_czk = ?, item_count = ?, limit_raised = ?, updated_at = ? WHERE id = ?', [
                self::total($lines), self::pieces($lines), $raised === [] ? null : json_encode($raised, JSON_THROW_ON_ERROR), $this->clock->nowDb(), $id,
            ]);
            $this->repo->addHistory($id, 'picked_up', 'picked_up', 'edit', 'staff', $staff->userId, null, $this->clock->nowDb());
            $sale = $this->get($id);
            $this->audit->record($staff->userId, 'store_sale.update', 'reservation', $id, $before, $sale, $ip);

            return ['sale' => $sale, 'today' => $this->summary($this->calendar->today())];
        });
    }

    /**
     * POST /admin/store-sales/{id}/void («Vrátit» in the toast, «Stornovat prodej»): status
     * cancelled, the pieces go back to the limit and a raise made by the sale is taken back
     * (today and later only; a past day's limit no longer matters). Idempotent.
     *
     * @return array<string, mixed>
     */
    public function void(int $id, StaffSession $staff, string $ip): array
    {
        return Database::retryingTransaction($this->pdo, function () use ($id, $staff, $ip): array {
            $row = $this->saleRow($id);
            if ($row['status'] === 'picked_up') {
                $products = array_column($this->repo->items([$id])[$id], 'productId');
                $raised = self::raisedOf($row);
                $lock = array_values(array_unique([...$products, ...array_map('intval', array_keys($raised))]));
                $this->lockProducts($lock);
                $date = PickupCalendar::parseDate((string) $row['pickup_date']);
                $now = $this->clock->nowDb();
                Database::run($this->pdo, "UPDATE reservations SET status = 'cancelled', cancelled_at = ?, cancel_source = 'staff', cancelled_by = ?, updated_at = ? WHERE id = ?", [
                    $now, $staff->userId, $now, $id,
                ]);
                if ($date >= $this->calendar->today()) {
                    $this->lowerLimits($date, $raised, $staff, $ip);
                }
                $this->repo->addHistory($id, 'picked_up', 'cancelled', 'cancel', 'staff', $staff->userId, null, $now);
                $this->audit->record($staff->userId, 'store_sale.void', 'reservation', $id, ['status' => 'picked_up'], ['status' => 'cancelled'], $ip);
            }

            return ['sale' => $this->get($id), 'today' => $this->summary($this->calendar->today())];
        });
    }

    /** @return array<string, mixed> */
    public function get(int $id): array
    {
        return $this->views([$this->saleRow($id)])[0];
    }

    /**
     * «zapsala Marie D.»: first name + initial of the last name, and whether the Czech verb
     * takes the feminine ending. Czech women's surnames end in -á (Dvořáková, Malá); with
     * only one name, a first name ending in -a or a few common -e names (Marie, Lucie) count.
     *
     * @return array{name: string, female: bool}|null
     */
    public static function staffLabel(?string $fullName): ?array
    {
        $parts = preg_split('/\s+/u', trim((string) $fullName), -1, PREG_SPLIT_NO_EMPTY) ?: [];
        if ($parts === []) {
            return null;
        }
        $first = $parts[0];
        $last = count($parts) > 1 ? $parts[count($parts) - 1] : null;
        $lower = static fn(string $s): string => mb_strtolower($s);
        $female = $last !== null
            ? str_ends_with($lower($last), 'á')
            : (str_ends_with($lower($first), 'a') || in_array($lower($first), ['marie', 'lucie', 'alice', 'beatrice', 'denise', 'nikole'], true));

        return ['name' => $last === null ? $first : $first . ' ' . mb_strtoupper(mb_substr($last, 0, 1)) . '.', 'female' => $female];
    }

    /**
     * @param array<string, mixed> $body
     * @return array{0: list<array{productId: int, qty: int}>, 1: array<int, int>}
     */
    private static function parse(array $body): array
    {
        $items = Cart::parse($body['items'] ?? null);
        $over = [];
        $raw = $body['overLimit'] ?? [];
        if (!is_array($raw) || !array_is_list($raw) || count($raw) > Cart::MAX_LINES) {
            throw ApiError::validation(['overLimit' => 'Neplatný seznam kusů nad limit.']);
        }
        foreach ($raw as $o) {
            $id = is_array($o) ? ($o['productId'] ?? null) : null;
            $qty = is_array($o) ? ($o['qty'] ?? null) : null;
            if (!is_int($id) || $id <= 0 || !is_int($qty) || $qty < 0 || $qty > Cart::MAX_QTY) {
                throw ApiError::validation(['overLimit' => 'Počet kusů nad limit musí být 0 až ' . Cart::MAX_QTY . '.']);
            }
            $over[$id] = ($over[$id] ?? 0) + $qty;
        }

        return [$items, $over];
    }

    /**
     * Locks the products, takes back $oldRaised (edit), checks every line against what is
     * left and raises the limit where the staff allowed it.
     *
     * @param list<array{productId: int, qty: int}> $items
     * @param array<int, int> $overLimit
     * @param list<int> $alsoLock
     * @param array<int, int> $oldRaised
     * @return array{0: list<array{productId: int, name: string, unitPriceCzk: int, qty: int}>, 1: array<int, int>}
     */
    private function fit(\DateTimeImmutable $date, array $items, array $overLimit, ?int $excludeId, array $alsoLock, StaffSession $staff, string $ip, array $oldRaised = []): array
    {
        $ids = array_column($items, 'productId');
        $this->lockProducts(array_values(array_unique([...$ids, ...$alsoLock])));
        if ($oldRaised !== []) {
            $this->lowerLimits($date, $oldRaised, $staff, $ip);
        }
        $stock = $this->stock->forDay($date, $ids, $excludeId);
        $lines = [];
        $raise = [];
        foreach ($items as $item) {
            $p = $stock[$item['productId']] ?? null;
            if ($p === null || !$p['baked']) {
                throw new ApiError(409, 'unavailable', 'Tento produkt se dnes neprodává.', [], ['productId' => $item['productId'], 'name' => $p['name'] ?? null]);
            }
            $left = $p['remaining'];
            if ($left !== null && $item['qty'] > $left) {
                $missing = $item['qty'] - $left;
                if (($overLimit[$p['id']] ?? 0) < $missing) {
                    throw new ApiError(409, 'limit_reached', "{$p['name']}: denní limit je vyčerpaný", [], [
                        'productId' => $p['id'], 'name' => $p['name'], 'remaining' => $left, 'requested' => $item['qty'], 'limit' => $p['limit'],
                    ]);
                }
                $raise[$p['id']] = ['missing' => $missing, 'limit' => (int) $p['limit']];
            }
            $lines[] = ['productId' => $p['id'], 'name' => $p['name'], 'unitPriceCzk' => $p['priceCzk'], 'qty' => $item['qty']];
        }
        $raised = [];
        foreach ($raise as $id => $r) {
            $this->setLimit($id, $date, $r['limit'] + $r['missing'], $staff, $ip, "Limit zvýšen prodejem na prodejně, +{$r['missing']} ks");
            $raised[$id] = $r['missing'];
        }
        ksort($raised);

        return [$lines, $raised];
    }

    /** @param array<int|string, int> $raised */
    private function lowerLimits(\DateTimeImmutable $date, array $raised, StaffSession $staff, string $ip): void
    {
        if ($raised === []) {
            return;
        }
        $stock = $this->stock->forDay($date, array_map('intval', array_keys($raised)));
        foreach ($raised as $id => $pieces) {
            $limit = $stock[(int) $id]['limit'] ?? null;
            if ($limit === null || $pieces <= 0) {
                continue;
            }
            $this->setLimit((int) $id, $date, max(0, $limit - $pieces), $staff, $ip, "Limit snížen po stornu prodeje na prodejně, −{$pieces} ks");
        }
    }

    private function setLimit(int $id, \DateTimeImmutable $date, int $limit, StaffSession $staff, string $ip, string $note): void
    {
        $ymd = $date->format('Y-m-d');
        $before = Database::run($this->pdo, 'SELECT daily_limit FROM product_day_limits WHERE product_id = ? AND date = ?', [$id, $ymd])->fetchColumn();
        Database::run($this->pdo, 'INSERT INTO product_day_limits (product_id, date, daily_limit, updated_at) VALUES (?, ?, ?, ?) AS new
            ON DUPLICATE KEY UPDATE daily_limit = new.daily_limit, updated_at = new.updated_at', [$id, $ymd, $limit, $this->clock->nowDb()]);
        $this->audit->record($staff->userId, 'product.day_limit', 'product', $id, ['date' => $ymd, 'limit' => $before === false ? null : $before], [
            'date' => $ymd, 'limit' => $limit, 'note' => $note,
        ], $ip);
    }

    /** @param list<int> $ids */
    private function lockProducts(array $ids): void
    {
        sort($ids);
        if ($ids !== []) {
            Database::run($this->pdo, 'SELECT id FROM products WHERE id IN (' . Database::placeholders($ids) . ') ORDER BY id FOR UPDATE', $ids);
        }
    }

    /** @param list<array{productId: int, name: string, unitPriceCzk: int, qty: int}> $lines */
    private function insertLines(int $id, array $lines): void
    {
        $stmt = $this->pdo->prepare("INSERT INTO reservation_items (reservation_id, product_id, product_name_snapshot, unit_price_snapshot, qty, progress_status)
            VALUES (?, ?, ?, ?, ?, 'packed')");
        foreach ($lines as $l) {
            $stmt->execute([$id, $l['productId'], $l['name'], $l['unitPriceCzk'], $l['qty']]);
        }
    }

    /** @return array<string, mixed> */
    private function saleRow(int $id): array
    {
        $row = Database::run($this->pdo, "SELECT * FROM reservations WHERE id = ? AND channel = 'store' FOR UPDATE", [$id])->fetch();
        if (!is_array($row)) {
            throw new ApiError(404, 'not_found', 'Prodej nenalezen.');
        }

        return $row;
    }

    /**
     * @param list<array<string, mixed>> $rows
     * @return list<array<string, mixed>>
     */
    private function views(array $rows): array
    {
        $ids = array_map(static fn(array $r): int => (int) $r['id'], $rows);
        $items = $this->repo->items($ids);
        $staff = self::staffNames($this->pdo, array_map(static fn(array $r): ?int => $r['created_by'] === null ? null : (int) $r['created_by'], $rows));

        return array_map(static fn(array $r): array => [
            'id' => (int) $r['id'],
            'number' => (int) $r['number'],
            'date' => $r['pickup_date'],
            'time' => substr((string) $r['window_start'], 0, 5),
            'status' => $r['status'] === 'picked_up' ? 'sold' : 'cancelled',
            'items' => $items[(int) $r['id']] ?? [],
            'pieces' => (int) $r['item_count'],
            'totalCzk' => (int) $r['total_czk'],
            'limitRaised' => (object) self::raisedOf($r),
            'createdBy' => $r['created_by'] === null ? null : ($staff[(int) $r['created_by']] ?? null),
        ], $rows);
    }

    /**
     * @param array<int|null> $ids
     * @return array<int, array{name: string, female: bool}>
     */
    public static function staffNames(\PDO $pdo, array $ids): array
    {
        $ids = array_values(array_unique(array_filter($ids, static fn(?int $id): bool => $id !== null)));
        if ($ids === []) {
            return [];
        }
        $out = [];
        foreach (Database::all($pdo, 'SELECT id, name FROM staff_users WHERE id IN (' . Database::placeholders($ids) . ')', $ids) as $s) {
            $label = self::staffLabel((string) $s['name']);
            if ($label !== null) {
                $out[(int) $s['id']] = $label;
            }
        }

        return $out;
    }

    /**
     * @param array<string, mixed> $row
     * @return array<int, int>
     */
    private static function raisedOf(array $row): array
    {
        $raw = is_string($row['limit_raised'] ?? null) ? json_decode($row['limit_raised'], true) : null;
        $out = [];
        foreach (is_array($raw) ? $raw : [] as $id => $pieces) {
            $out[(int) $id] = (int) $pieces;
        }

        return $out;
    }

    /** @param list<array{qty: int, unitPriceCzk: int}> $lines */
    private static function total(array $lines): int
    {
        return array_sum(array_map(static fn(array $l): int => $l['qty'] * $l['unitPriceCzk'], $lines));
    }

    /** @param list<array{qty: int}> $lines */
    private static function pieces(array $lines): int
    {
        return array_sum(array_column($lines, 'qty'));
    }
}
