<?php

declare(strict_types=1);

namespace Bakery\Account;

use Bakery\Audit\AuditLog;
use Bakery\Catalog\Media;
use Bakery\Catalog\ProductService;
use Bakery\Http\ApiError;
use Bakery\Pickup\PickupCalendar;
use Bakery\Pickup\ShopService;
use Bakery\Reservations\ReservationInput;
use Bakery\Reservations\ReservationRepository;
use Bakery\Reservations\ReservationService;
use Bakery\Support\Clock;
use Bakery\Support\Database;

/**
 * The customer's profile (W-M26–W-M28, W-D08): contact and address, own reservations
 * (made under the account or with its e-mail, Q11), favourites and "Objednat znovu".
 */
final class AccountService
{
    public const UPCOMING_LIMIT = 50;
    public const PAST_PER_PAGE = 10;
    public const PAST_MAX_PER_PAGE = 50;

    public function __construct(
        private readonly \PDO $pdo,
        private readonly Clock $clock,
        private readonly PickupCalendar $calendar,
        private readonly ReservationRepository $repo,
        private readonly ReservationService $reservations,
        private readonly ProductService $products,
        private readonly ShopService $shop,
        private readonly AuditLog $audit,
        private readonly Media $media,
    ) {}

    /** @return array<string, mixed> */
    public function profile(CustomerSession $customer): array
    {
        $row = Database::run($this->pdo, 'SELECT a.id, a.email, a.email_verified_at, a.created_at, a.last_login_at, c.name, c.phone
            FROM customer_accounts a JOIN customers c ON c.id = a.customer_id WHERE a.id = ?', [$customer->accountId])->fetch();
        \assert(is_array($row));
        $address = Database::run($this->pdo, 'SELECT street, city, postcode, note FROM customer_addresses
            WHERE account_id = ? AND is_default = 1 ORDER BY id DESC LIMIT 1', [$customer->accountId])->fetch();

        return [
            'id' => (int) $row['id'],
            'name' => $row['name'],
            'email' => $row['email'],
            'phone' => $row['phone'],
            'emailVerified' => $row['email_verified_at'] !== null,
            'address' => is_array($address) ? [
                'street' => $address['street'],
                'city' => $address['city'],
                'postcode' => substr((string) $address['postcode'], 0, 3) . ' ' . substr((string) $address['postcode'], 3),
                'note' => $address['note'],
            ] : null,
            'createdAt' => ReservationRepository::iso((string) $row['created_at']),
            'lastLoginAt' => ReservationRepository::iso($row['last_login_at'] === null ? null : (string) $row['last_login_at']),
        ];
    }

    /**
     * PATCH /me: name, phone ('' or null removes it), address (object, or null removes it).
     * The login e-mail is not editable here.
     *
     * @param array<string, mixed> $body
     * @return array<string, mixed>
     */
    public function updateProfile(CustomerSession $customer, array $body, string $ip): array
    {
        $current = $this->profile($customer);
        $fields = [];
        [$name, , $phone, $contactFields] = ReservationInput::contact([
            'name' => array_key_exists('name', $body) ? $body['name'] : $current['name'],
            'email' => $customer->email,
            'phone' => array_key_exists('phone', $body) ? ($body['phone'] ?? '') : ($current['phone'] ?? ''),
        ], true);
        foreach ($contactFields as $key => $message) {
            $fields[substr($key, strlen('customer.'))] = $message;
        }
        $address = false;
        if (array_key_exists('address', $body)) {
            $address = $body['address'] === null ? null : self::address($body['address'], $fields);
        }
        if ($fields !== []) {
            throw ApiError::validation($fields);
        }

        Database::transaction($this->pdo, function () use ($customer, $name, $phone, $address, $ip): void {
            $now = $this->clock->nowDb();
            Database::run($this->pdo, 'UPDATE customers SET name = ?, phone = ?, updated_at = ? WHERE id = ?', [$name, $phone, $now, $customer->customerId]);
            if ($address !== false) {
                Database::run($this->pdo, 'DELETE FROM customer_addresses WHERE account_id = ?', [$customer->accountId]);
                if ($address !== null) {
                    Database::run($this->pdo, 'INSERT INTO customer_addresses (account_id, street, city, postcode, note, is_default, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)', [
                        $customer->accountId, $address['street'], $address['city'], $address['postcode'], $address['note'], $now,
                    ]);
                }
            }
            Database::run($this->pdo, 'UPDATE customer_accounts SET updated_at = ? WHERE id = ?', [$now, $customer->accountId]);
            // No personal data in the audit entry (GDPR, phase 4).
            $this->audit->record(null, 'customer.profile_update', 'customer_account', $customer->accountId, null, null, $ip);
        });

        return $this->profile($customer);
    }

    /**
     * GET /me/reservations?scope=upcoming|past[&page=&perPage=]. Upcoming = pickup today or
     * later (any status, soonest first, max 50); past = earlier days, newest first, paged.
     *
     * @param array<string, mixed> $query
     * @return array<string, mixed>
     */
    public function reservations(CustomerSession $customer, array $query): array
    {
        $scope = $query['scope'] ?? 'upcoming';
        if (!in_array($scope, ['upcoming', 'past'], true)) {
            throw ApiError::validation(['scope' => 'Neplatný rozsah, použijte upcoming nebo past.']);
        }
        $today = $this->calendar->today()->format('Y-m-d');
        $owner = '(customer_id = ? OR customer_email = ?)';
        $params = [$customer->customerId, $customer->email, $today];
        if ($scope === 'upcoming') {
            $rows = Database::all($this->pdo, "SELECT * FROM reservations WHERE {$owner} AND pickup_date >= ?
                ORDER BY pickup_date, window_start, number LIMIT " . self::UPCOMING_LIMIT, $params);
            $paging = null;
        } else {
            $page = self::positiveInt($query['page'] ?? null, 1, 1000);
            $perPage = self::positiveInt($query['perPage'] ?? null, self::PAST_PER_PAGE, self::PAST_MAX_PER_PAGE);
            $total = (int) Database::run($this->pdo, "SELECT COUNT(*) FROM reservations WHERE {$owner} AND pickup_date < ?", $params)->fetchColumn();
            $rows = Database::all($this->pdo, "SELECT * FROM reservations WHERE {$owner} AND pickup_date < ?
                ORDER BY pickup_date DESC, window_start DESC, number DESC LIMIT {$perPage} OFFSET " . (($page - 1) * $perPage), $params);
            $paging = ['page' => $page, 'perPage' => $perPage, 'total' => $total, 'hasMore' => $page * $perPage < $total];
        }
        $items = $this->repo->items(array_map(static fn(array $r): int => (int) $r['id'], $rows));

        return [
            'scope' => $scope,
            'reservations' => array_map(fn(array $r): array => $this->view($r, $items[(int) $r['id']] ?? []), $rows),
            'paging' => $paging,
            'photos' => $this->photos(array_merge([], ...array_values($items))),
        ];
    }

    /** @return array<string, mixed> */
    public function reservation(CustomerSession $customer, int $number): array
    {
        $row = $this->owned($customer, $number);
        $id = (int) $row['id'];

        return $this->view($row, $this->repo->items([$id])[$id]);
    }

    /**
     * Customer view of a reservation = the guest page's view plus edit/reorder hints.
     *
     * @param array<string, mixed> $row
     * @param list<array<string, mixed>> $items
     * @return array<string, mixed>
     */
    public function view(array $row, array $items): array
    {
        $view = $this->reservations->publicView($row, $items);

        return $view + [
            'channel' => $row['channel'],
            // Delivery orders are changed by phone (the slot and fee depend on the cart).
            'editState' => $row['fulfilment'] === 'delivery' && $view['cancelState'] === 'allowed' ? 'disabled' : $view['cancelState'],
            'editUntil' => $view['cancelUntil'],
        ];
    }

    /**
     * GET /me/favourites: the customer's most ordered products (pieces in non-cancelled
     * orders) that are on the web offer, as product cards for the first bookable day.
     *
     * @return array<string, mixed>
     */
    public function favourites(CustomerSession $customer, mixed $limit): array
    {
        $limit = self::positiveInt($limit, 2, 8);
        $ids = array_values(array_map('intval', Database::run($this->pdo, 'SELECT i.product_id FROM reservation_items i
            JOIN reservations r ON r.id = i.reservation_id
            JOIN products p ON p.id = i.product_id AND p.deleted_at IS NULL AND p.visible_on_web = 1
            WHERE (r.customer_id = ? OR r.customer_email = ?) AND r.status <> \'cancelled\'
            GROUP BY i.product_id ORDER BY SUM(i.qty) DESC, MAX(r.pickup_date) DESC, i.product_id LIMIT ' . $limit, [
            $customer->customerId, $customer->email,
        ])->fetchAll(\PDO::FETCH_COLUMN)));
        $date = $this->offerDate(null);
        if ($ids === []) {
            return ['date' => $date->format('Y-m-d'), 'products' => []];
        }
        // FIELD() keeps the order of the ranking; the ids are integers from the DB.
        $cards = $this->products->offerWhere($date, 'p.id IN (' . Database::placeholders($ids) . ')', $ids, 'FIELD(p.id, ' . implode(', ', $ids) . ')');

        return ['date' => $date->format('Y-m-d'), 'products' => $cards];
    }

    /**
     * POST /me/reservations/{number}/reorder [{date}]: the order's items as a new cart for
     * the given or first bookable day, checked against that day's stock (unavailable
     * products and reduced quantities are flagged, the cart is not saved anywhere).
     *
     * @param array<string, mixed> $body
     * @return array<string, mixed>
     */
    public function reorder(CustomerSession $customer, int $number, array $body): array
    {
        $row = $this->owned($customer, $number);
        $id = (int) $row['id'];
        $items = $this->repo->items([$id])[$id];
        $names = array_column($items, 'name', 'productId');
        $date = $this->offerDate(array_key_exists('date', $body) ? PickupCalendar::parseDate($body['date']) : null);
        $check = $this->shop->validateCart([
            'date' => $date->format('Y-m-d'),
            'items' => array_map(static fn(array $i): array => ['productId' => $i['productId'], 'qty' => $i['qty']], $items),
        ]);
        $cart = $check['cart'];
        \assert(is_array($cart) && is_array($cart['lines']));
        $cart['lines'] = array_map(static fn(array $l): array => ['name' => $l['name'] ?? $names[$l['productId']] ?? null] + $l, $cart['lines']);
        $check['cart'] = $cart;

        return ['fromNumber' => (int) $row['number']] + $check;
    }

    /**
     * POST /me/reservations/{number}/validate {date, items, windowId?}: the cart check for
     * "Upravit" (Q7). Like /public/cart/validate, but the order's own pieces and window place
     * count as free, its items stay allowed when hidden on the web since, and the day's
     * windows come along (same view the PATCH will judge by).
     *
     * @param array<string, mixed> $body
     * @return array<string, mixed>
     */
    public function validateEdit(CustomerSession $customer, int $number, array $body): array
    {
        $row = $this->owned($customer, $number);
        if (!in_array($row['status'], ['new', 'confirmed'], true)) {
            throw new ApiError(409, 'not_editable', 'Vyzvednutou ani zrušenou rezervaci nejde upravit.');
        }
        $id = (int) $row['id'];
        $oldIds = array_column($this->repo->items([$id])[$id], 'productId');
        $check = $this->shop->validateCart($body, $id, array_map('intval', $oldIds));
        $windows = $this->shop->windows(PickupCalendar::parseDate($body['date'] ?? null), $id);

        return $check + ['windows' => $windows['windows'], 'allFull' => $windows['allFull'], 'nextFreeDay' => $windows['nextFreeDay']];
    }

    /**
     * Small product photos for the order cards (one query for the whole list): productId → src,
     * only products that still have a photo.
     *
     * @param list<array{productId: int}> $items
     * @return array<string, string>
     */
    private function photos(array $items): array
    {
        $ids = array_values(array_unique(array_column($items, 'productId')));
        if ($ids === []) {
            return [];
        }
        $out = [];
        foreach (Database::all($this->pdo, 'SELECT id, photo_path, photo_variants FROM products WHERE id IN (' . Database::placeholders($ids) . ')', $ids) as $p) {
            $photo = $this->media->photo(is_string($p['photo_path']) ? $p['photo_path'] : null, is_string($p['photo_variants']) ? $p['photo_variants'] : null);
            if ($photo !== null) {
                $out[(string) $p['id']] = (string) $photo['thumb'];
            }
        }

        return $out;
    }

    /** @return array<string, mixed> */
    private function owned(CustomerSession $customer, int $number): array
    {
        $row = $this->repo->findOwned($number, $customer->customerId, $customer->email);
        if ($row === null) {
            throw new ApiError(404, 'not_found', 'Rezervace nenalezena.');
        }

        return $row;
    }

    private function offerDate(?\DateTimeImmutable $date): \DateTimeImmutable
    {
        if ($date !== null) {
            return $date;
        }
        $first = $this->shop->days()['firstBookable'];

        return $first === null ? $this->calendar->today()->modify('+1 day') : PickupCalendar::parseDate($first);
    }

    /**
     * @param array<string, string> $fields
     * @return array{street: string, city: string, postcode: string, note: string|null}|null
     */
    public static function address(mixed $value, array &$fields): ?array
    {
        if (!is_array($value)) {
            $fields['address'] = 'Adresa má neplatný tvar.';

            return null;
        }
        $text = static fn(string $key): string => is_string($value[$key] ?? null) ? trim(preg_replace('/\s+/u', ' ', $value[$key]) ?? '') : '';
        $street = $text('street');
        $city = $text('city');
        $postcode = preg_replace('/\s/', '', $text('postcode')) ?? '';
        $note = $text('note');
        if (mb_strlen($street) < 3 || mb_strlen($street) > 160) {
            $fields['address.street'] = 'Vyplňte ulici a číslo domu.';
        }
        if (mb_strlen($city) < 2 || mb_strlen($city) > 80) {
            $fields['address.city'] = 'Vyplňte obec.';
        }
        if (preg_match('/^\d{5}$/', $postcode) !== 1) {
            $fields['address.postcode'] = 'Zadejte PSČ ve tvaru 110 00.';
        }
        if (mb_strlen($note) > 300) {
            $fields['address.note'] = 'Poznámka může mít nejvýš 300 znaků.';
        }

        return ['street' => $street, 'city' => $city, 'postcode' => $postcode, 'note' => $note === '' ? null : $note];
    }

    private static function positiveInt(mixed $value, int $default, int $max): int
    {
        if (is_string($value) && ctype_digit($value)) {
            $value = (int) $value;
        }
        if (!is_int($value) || $value < 1) {
            return $default;
        }

        return min($value, $max);
    }
}
