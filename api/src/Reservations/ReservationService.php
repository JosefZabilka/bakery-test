<?php

declare(strict_types=1);

namespace Bakery\Reservations;

use Bakery\Account\CustomerSession;
use Bakery\Audit\AuditLog;
use Bakery\Auth\StaffSession;
use Bakery\Http\ApiError;
use Bakery\Pickup\PickupCalendar;
use Bakery\Support\Clock;
use Bakery\Support\Database;
use Bakery\Support\Idempotency;

/**
 * Creates (web guest, phone) and edits reservations. Stock and window capacity are
 * checked under row locks in the same transaction as the insert, together with the
 * customer, the history, the audit entry and the e-mail in the outbox.
 */
final class ReservationService
{
    public function __construct(
        private readonly \PDO $pdo,
        private readonly Clock $clock,
        private readonly PickupCalendar $calendar,
        private readonly StockGuard $guard,
        private readonly ReservationRepository $repo,
        private readonly Customers $customers,
        private readonly ReservationEmails $emails,
        private readonly AuditLog $audit,
        private readonly Idempotency $idempotency,
        private readonly OrderLinks $links,
    ) {}

    /**
     * POST /public/reservations (staff = null) and POST /admin/reservations (phone).
     * A signed-in customer's web reservation is filed under the account's customer, so it
     * shows in the profile even when another e-mail was typed into the checkout.
     *
     * @param array<string, mixed> $body
     * @return array{status: int, body: array<string, mixed>}
     */
    public function create(array $body, ?StaffSession $staff, string $ip, ?string $idempotencyKey, ?int $accountCustomerId = null): array
    {
        $web = $staff === null;
        $input = ReservationInput::fromBody($body, $web);
        $scope = $web ? 'reservation.web' : 'reservation.phone';

        return Database::retryingTransaction($this->pdo, function () use ($input, $staff, $ip, $idempotencyKey, $web, $body, $scope, $accountCustomerId): array {
            if ($idempotencyKey !== null) {
                $prior = $this->idempotency->claim($scope, $idempotencyKey, $body);
                if ($prior !== null) {
                    return $prior;
                }
            }
            $web ? $this->calendar->assertBookable($input->date) : $this->calendar->assertStaffBookable($input->date);

            $check = $this->guard->check($input->date, $input->items, $input->windowId, $web, null, true);
            $this->assertFits($check, $input, $web);
            \assert($check->window !== null);

            $now = $this->clock->nowDb();
            $customerId = $accountCustomerId ?? $this->customers->upsert($input->name, $input->email, $input->phone, $now);
            $pieces = $check->pieces();
            $total = $check->totalCzk();
            $cancelUntil = $this->calendar->cancelUntil($input->date, $check->window['start'], $pieces, $total);
            Database::run($this->pdo, 'INSERT INTO reservations (customer_id, customer_name, customer_email, customer_phone, channel, pickup_date,
                    window_id, window_start, window_end, status, total_czk, item_count, note, created_by, cancel_until, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
                $customerId, $input->name, $input->email, $input->phone, $web ? 'web' : 'phone', $input->date->format('Y-m-d'),
                $input->windowId, $check->window['start'], $check->window['end'], $web ? 'new' : 'confirmed', $total, $pieces,
                $input->note, $staff?->userId, $cancelUntil?->format(Clock::DB_FORMAT), $now,
            ]);
            $id = (int) $this->pdo->lastInsertId();
            Database::run($this->pdo, 'UPDATE reservations SET number = ? WHERE id = ?', [$id + ReservationRepository::NUMBER_OFFSET, $id]);
            $this->insertItems($id, $check, []);
            $status = $web ? 'new' : 'confirmed';
            $this->repo->addHistory($id, null, $status, 'create', $web ? 'customer' : 'staff', $staff?->userId, null, $now);

            $row = $this->repo->get($id);
            $items = $this->repo->items([$id])[$id];
            if ($staff !== null) {
                $this->audit->record($staff->userId, 'reservation.create', 'reservation', $id, null, ReservationRepository::adminView($row, $items), $ip);
            }
            $selfCancel = $this->calendar->rules()->selfCancelEnabled;
            $this->emails->received($row, $items, $selfCancel);

            $response = ['status' => 201, 'body' => $web
                ? ['reservation' => $this->publicView($row, $items)]
                : ['reservation' => ReservationRepository::adminView($row, $items)]];
            if ($idempotencyKey !== null) {
                $this->idempotency->store($scope, $idempotencyKey, $response['status'], $response['body']);
            }

            return $response;
        });
    }

    /**
     * PATCH /admin/reservations/{id}: items, window, day, note, contact.
     *
     * @param array<string, mixed> $body
     * @return array<string, mixed>
     */
    public function update(int $id, array $body, StaffSession $staff, string $ip): array
    {
        return Database::retryingTransaction($this->pdo, function () use ($id, $body, $staff, $ip): array {
            $row = $this->repo->get($id, true);
            if (!in_array($row['status'], ['new', 'confirmed'], true)) {
                throw new ApiError(409, 'not_editable', 'Vyzvednutou ani zrušenou rezervaci nejde upravit.');
            }
            $oldItems = $this->repo->items([$id])[$id];
            $before = ReservationRepository::adminView($row, $oldItems);

            $fields = [];
            $date = PickupCalendar::parseDate($row['pickup_date']);
            if (array_key_exists('date', $body)) {
                $date = PickupCalendar::parseDate($body['date']);
            }
            $windowId = (int) $row['window_id'];
            if (array_key_exists('windowId', $body)) {
                if (!is_int($body['windowId']) || $body['windowId'] <= 0) {
                    $fields['windowId'] = 'Vyberte čas vyzvednutí.';
                } else {
                    $windowId = $body['windowId'];
                }
            }
            $items = array_map(static fn(array $i): array => ['productId' => $i['productId'], 'qty' => $i['qty']], $oldItems);
            if (array_key_exists('items', $body)) {
                $items = Cart::parse($body['items']);
            }
            $note = $row['note'];
            if (array_key_exists('note', $body)) {
                $note = ReservationInput::note($body['note'], $fields);
            }
            [$name, $email, $phone] = [(string) $row['customer_name'], $row['customer_email'], $row['customer_phone']];
            if (is_array($body['customer'] ?? null)) {
                [$name, $email, $phone, $contactFields] = ReservationInput::contact($body['customer'], false);
                $fields += $contactFields;
            }
            if ($fields !== []) {
                throw ApiError::validation($fields);
            }
            $moved = $date->format('Y-m-d') !== $row['pickup_date'] || $windowId !== (int) $row['window_id'];
            if ($date->format('Y-m-d') !== $row['pickup_date']) {
                $this->calendar->assertStaffBookable($date);
            }

            $check = $this->guard->check(
                $date,
                $items,
                $windowId,
                false,
                $id,
                true,
                array_column($oldItems, 'productId'),
                [(int) $row['window_id']]
            );
            $overbook = ($body['allowWindowOverbook'] ?? false) === true || !$moved;
            $this->assertFits($check, new ReservationInput($date, $windowId, $items, $name, $email, $phone, $note, $overbook), false);
            \assert($check->window !== null);

            $now = $this->clock->nowDb();
            $customerId = (int) $row['customer_id'];
            if ($email !== $row['customer_email'] || $phone !== $row['customer_phone'] || $name !== $row['customer_name']) {
                $customerId = $this->customers->upsert($name, $email, $phone, $now);
            }
            $prices = [];
            foreach ($oldItems as $old) {
                $prices[$old['productId']] = $old['unitPriceCzk'];
            }
            Database::run($this->pdo, 'DELETE FROM reservation_items WHERE reservation_id = ?', [$id]);
            $total = $this->insertItems($id, $check, $prices);
            $pieces = $check->pieces();
            $cancelUntil = $this->calendar->cancelUntil($date, $check->window['start'], $pieces, $total);
            Database::run($this->pdo, 'UPDATE reservations SET customer_id = ?, customer_name = ?, customer_email = ?, customer_phone = ?,
                    pickup_date = ?, window_id = ?, window_start = ?, window_end = ?, total_czk = ?, item_count = ?, note = ?,
                    cancel_until = ?, updated_at = ? WHERE id = ?', [
                $customerId, $name, $email, $phone, $date->format('Y-m-d'), $windowId, $check->window['start'], $check->window['end'],
                $total, $pieces, $note, $cancelUntil?->format(Clock::DB_FORMAT), $now, $id,
            ]);
            $this->repo->addHistory($id, (string) $row['status'], (string) $row['status'], 'edit', 'staff', $staff->userId, null, $now);

            $after = $this->repo->get($id);
            $newItems = $this->repo->items([$id])[$id];
            $afterView = ReservationRepository::adminView($after, $newItems);
            $this->audit->record($staff->userId, 'reservation.update', 'reservation', $id, $before, $afterView, $ip);

            $orderChanged = $moved || self::itemKey($oldItems) !== self::itemKey($newItems);
            if ($orderChanged) {
                $kept = array_column($newItems, 'productId');
                $removed = array_values(array_filter($oldItems, static fn(array $i): bool => !in_array($i['productId'], $kept, true)));
                $this->emails->changed($after, $newItems, $removed, $this->calendar->rules()->selfCancelEnabled);
            }

            return $afterView;
        });
    }

    /**
     * PATCH /me/reservations/{number} (Q7 "Upravit"): day, window, items and note of the
     * signed-in customer's own reservation, until its self-cancel deadline. Same stock and
     * window rules as the checkout (a full window only blocks a move into it); prices of
     * items already in the order are kept. Refused when the edited order's own deadline
     * (e.g. it became a large order) has already passed.
     *
     * @param array<string, mixed> $body
     * @return array{row: array<string, mixed>, items: list<array<string, mixed>>, changed: bool}
     */
    public function updateByCustomer(int $number, CustomerSession $customer, array $body, string $ip): array
    {
        return Database::retryingTransaction($this->pdo, function () use ($number, $customer, $body, $ip): array {
            $row = $this->repo->findOwned($number, $customer->customerId, $customer->email, true);
            if ($row === null) {
                throw new ApiError(404, 'not_found', 'Rezervace nenalezena.');
            }
            $id = (int) $row['id'];
            $oldItems = $this->repo->items([$id])[$id];
            if (!in_array($row['status'], ['new', 'confirmed'], true)) {
                throw new ApiError(409, 'not_editable', 'Vyzvednutou ani zrušenou rezervaci nejde upravit.');
            }
            $rules = $this->calendar->rules();
            if (ReservationRepository::cancelState($row, $rules->selfCancelEnabled, $this->clock) !== 'allowed') {
                throw new ApiError(409, 'edit_deadline_passed', 'Lhůta pro úpravy už uplynula. Zavolejte nám prosím.', [], [
                    'reservation' => $this->publicView($row, $oldItems),
                ]);
            }

            $fields = [];
            $date = PickupCalendar::parseDate($row['pickup_date']);
            if (array_key_exists('date', $body)) {
                try {
                    $date = PickupCalendar::parseDate($body['date']);
                } catch (ApiError $e) {
                    $fields += $e->fields;
                }
            }
            $windowId = (int) $row['window_id'];
            if (array_key_exists('windowId', $body)) {
                if (!is_int($body['windowId']) || $body['windowId'] <= 0) {
                    $fields['windowId'] = 'Vyberte čas vyzvednutí.';
                } else {
                    $windowId = $body['windowId'];
                }
            }
            $items = array_map(static fn(array $i): array => ['productId' => $i['productId'], 'qty' => $i['qty']], $oldItems);
            if (array_key_exists('items', $body)) {
                try {
                    $items = Cart::parse($body['items']);
                } catch (ApiError $e) {
                    $fields += $e->fields;
                }
            }
            $note = $row['note'];
            if (array_key_exists('note', $body)) {
                $note = ReservationInput::note($body['note'], $fields);
            }
            if ($fields !== []) {
                throw ApiError::validation($fields);
            }
            $dayChanged = $date->format('Y-m-d') !== $row['pickup_date'];
            $moved = $dayChanged || $windowId !== (int) $row['window_id'];
            if ($dayChanged) {
                $this->calendar->assertBookable($date);
            }

            // Items already in the order stay editable even when hidden on the web since
            // (e.g. a phone order); new ones must be on the web offer.
            $oldIds = array_column($oldItems, 'productId');
            $check = $this->guard->check($date, $items, $windowId, false, $id, true, $oldIds, [(int) $row['window_id']]);
            $lines = array_map(function (array $line) use ($oldIds): array {
                return in_array($line['productId'], $oldIds, true) || $this->onWeb($line['productId'])
                    ? $line
                    : ['qty' => 0, 'remaining' => 0, 'issue' => 'unavailable'] + $line;
            }, $check->lines);
            $check = new CartCheck($lines, $check->windowId, $check->window);
            $this->assertFits($check, new ReservationInput($date, $windowId, $items, (string) $row['customer_name'], null, null, $note, !$moved), false);
            \assert($check->window !== null);

            $prices = [];
            foreach ($oldItems as $old) {
                $prices[$old['productId']] = $old['unitPriceCzk'];
            }
            $pieces = $check->pieces();
            $total = 0;
            foreach ($check->lines as $line) {
                $total += ($prices[$line['productId']] ?? $line['unitPriceCzk']) * $line['qty'];
            }
            $cancelUntil = $this->calendar->cancelUntil($date, $check->window['start'], $pieces, $total);
            if ($cancelUntil === null || $this->clock->now() >= $cancelUntil) {
                throw new ApiError(409, 'edit_deadline_passed', 'Takto upravenou objednávku už nejde přijmout přes web, lhůta pro ni uplynula. Zavolejte nám prosím.', [], [
                    'cancelUntil' => $cancelUntil?->setTimezone(PickupCalendar::tz())->format(DATE_ATOM),
                ]);
            }

            $newKey = self::itemKey(array_map(static fn(array $l): array => ['productId' => $l['productId'], 'qty' => $l['qty']], $check->lines));
            $orderChanged = $moved || self::itemKey($oldItems) !== $newKey;
            if (!$orderChanged && $note === $row['note']) {
                return ['row' => $row, 'items' => $oldItems, 'changed' => false];
            }

            $now = $this->clock->nowDb();
            $before = ReservationRepository::adminView($row, $oldItems);
            Database::run($this->pdo, 'DELETE FROM reservation_items WHERE reservation_id = ?', [$id]);
            $this->insertItems($id, $check, $prices);
            Database::run($this->pdo, 'UPDATE reservations SET pickup_date = ?, window_id = ?, window_start = ?, window_end = ?, total_czk = ?,
                    item_count = ?, note = ?, cancel_until = ?, updated_at = ? WHERE id = ?', [
                $date->format('Y-m-d'), $windowId, $check->window['start'], $check->window['end'], $total, $pieces, $note,
                $cancelUntil->format(Clock::DB_FORMAT), $now, $id,
            ]);
            $this->repo->addHistory($id, (string) $row['status'], (string) $row['status'], 'edit', 'customer', null, null, $now);
            $after = $this->repo->get($id);
            $newItems = $this->repo->items([$id])[$id];
            $this->audit->record(null, 'reservation.update_by_customer', 'reservation', $id, $before, ReservationRepository::adminView($after, $newItems), $ip);
            if ($orderChanged) {
                $kept = array_column($newItems, 'productId');
                $removed = array_values(array_filter($oldItems, static fn(array $i): bool => !in_array($i['productId'], $kept, true)));
                $this->emails->changed($after, $newItems, $removed, $rules->selfCancelEnabled);
            }

            return ['row' => $after, 'items' => $newItems, 'changed' => true];
        });
    }

    /**
     * What the customer sees: confirmation (W-M16) and the guest order page.
     *
     * @param array<string, mixed> $row
     * @param list<array<string, mixed>> $items
     * @return array<string, mixed>
     */
    public function publicView(array $row, array $items): array
    {
        $number = (int) $row['number'];
        $email = is_string($row['customer_email']) ? $row['customer_email'] : null;
        $token = $email === null ? null : $this->links->token((int) $row['id'], $email);

        return [
            'number' => $number,
            'status' => $row['status'],
            'pickupDate' => $row['pickup_date'],
            'window' => ['start' => substr((string) $row['window_start'], 0, 5), 'end' => substr((string) $row['window_end'], 0, 5)],
            'items' => array_map(static fn(array $i): array => [
                'productId' => $i['productId'], 'name' => $i['name'], 'qty' => $i['qty'],
                'unitPriceCzk' => $i['unitPriceCzk'], 'lineTotalCzk' => $i['lineTotalCzk'],
            ], $items),
            'pieces' => (int) $row['item_count'],
            'totalCzk' => (int) $row['total_czk'],
            'customer' => ['name' => $row['customer_name']],
            'note' => $row['note'],
            'cancelUntil' => ReservationRepository::iso($row['cancel_until'] === null ? null : (string) $row['cancel_until']),
            'cancelState' => ReservationRepository::cancelState($row, $this->calendar->rules()->selfCancelEnabled, $this->clock),
            'cancelledAt' => ReservationRepository::iso($row['cancelled_at'] === null ? null : (string) $row['cancelled_at']),
            'createdAt' => ReservationRepository::iso((string) $row['created_at']),
            'cancelSource' => $row['cancel_source'],
            'token' => $token,
            'orderUrl' => $token === null ? null : $this->links->orderUrl($number, $token),
            'cancelUrl' => $token === null ? null : $this->links->cancelUrl($number, $token),
            'icsUrl' => $token === null ? null : '/api/v1/public/reservations/' . $number . '.ics?t=' . rawurlencode($token),
        ];
    }

    private function assertFits(CartCheck $check, ReservationInput $input, bool $web): void
    {
        if (!$check->windowKnown()) {
            throw ApiError::validation(['windowId' => 'Tento čas vyzvednutí v daný den není.']);
        }
        $extra = fn(): array => ['cart' => $check->toArray(), 'windows' => $this->calendar->windows($input->date)];
        if ($check->stockChanged()) {
            throw new ApiError(409, 'stock_changed', 'Mezitím se změnilo, kolik kusů zbývá. Košík jsme upravili, zkontrolujte ho a potvrďte znovu.', [], $extra());
        }
        if ($check->windowFull() && ($web || !$input->allowWindowOverbook)) {
            throw new ApiError(409, 'window_full', 'Vybraný čas vyzvednutí je mezitím plný. Vyberte prosím jiný.', [], $extra());
        }
    }

    /**
     * @param array<int, int> $keepPrices product id → unit price kept from the order before an edit
     * @return int total in Kč of the inserted items
     */
    private function insertItems(int $id, CartCheck $check, array $keepPrices): int
    {
        $stmt = $this->pdo->prepare('INSERT INTO reservation_items (reservation_id, product_id, product_name_snapshot, unit_price_snapshot, qty) VALUES (?, ?, ?, ?, ?)');
        $total = 0;
        foreach ($check->lines as $line) {
            $price = $keepPrices[$line['productId']] ?? $line['unitPriceCzk'];
            $stmt->execute([$id, $line['productId'], (string) $line['name'], $price, $line['qty']]);
            $total += $price * $line['qty'];
        }

        return $total;
    }

    private function onWeb(int $productId): bool
    {
        return Database::run($this->pdo, 'SELECT 1 FROM products WHERE id = ? AND visible_on_web = 1 AND deleted_at IS NULL', [$productId])->fetch() !== false;
    }

    /** @param list<array<string, mixed>> $items */
    private static function itemKey(array $items): string
    {
        $pairs = array_map(static fn(array $i): string => $i['productId'] . 'x' . $i['qty'], $items);
        sort($pairs);

        return implode(',', $pairs);
    }
}
