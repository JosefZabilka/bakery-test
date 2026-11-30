<?php

declare(strict_types=1);

namespace Bakery\Reservations;

use Bakery\Account\CustomerSession;
use Bakery\Audit\AuditLog;
use Bakery\Auth\StaffSession;
use Bakery\Catalog\ProductService;
use Bakery\Delivery\DeliveryRepository;
use Bakery\Delivery\DeliveryService;
use Bakery\Http\ApiError;
use Bakery\Pickup\PickupCalendar;
use Bakery\Production\OrderStatusSync;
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
        private readonly ?DeliveryService $delivery = null,
        private readonly ?DeliveryRepository $deliveries = null,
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
            $delivery = $input->isDelivery() ? $this->delivery : null;
            $request = $input->delivery;
            if ($delivery !== null && $request !== null) {
                // Delivery rules (on, pause, its own deadline) cover the pickup calendar's too.
                $delivery->assertDay($input->date);
            } else {
                $web ? $this->calendar->assertBookable($input->date) : $this->calendar->assertStaffBookable($input->date);
            }

            $check = $this->guard->check($input->date, $input->items, $delivery === null ? $input->windowId : null, $web, null, true);
            $slot = $delivery !== null && $request !== null ? $delivery->lockSlot($request->slotId, $input->date) : null;
            $this->assertFits($check, $input, $web);
            $order = $delivery !== null && $request !== null ? $delivery->assertOrder($request, $check) : null;
            $time = $slot ?? $check->window;
            \assert($time !== null);

            $now = $this->clock->nowDb();
            $customerId = $accountCustomerId ?? $this->customers->upsert($input->name, $input->email, $input->phone, $now);
            $pieces = $check->pieces();
            $total = $check->totalCzk();
            $cancelUntil = $delivery !== null
                ? $delivery->cancelUntil($input->date, $time['start'], $pieces, $total)
                : $this->calendar->cancelUntil($input->date, $time['start'], $pieces, $total);
            Database::run($this->pdo, 'INSERT INTO reservations (customer_id, customer_name, customer_email, customer_phone, channel, fulfilment, pickup_date,
                    window_id, window_start, window_end, status, total_czk, item_count, note, created_by, cancel_until, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
                $customerId, $input->name, $input->email, $input->phone, $web ? 'web' : 'phone', $input->fulfilment, $input->date->format('Y-m-d'),
                $delivery === null ? $input->windowId : null, $time['start'], $time['end'], $web ? 'new' : 'confirmed', $total, $pieces,
                $input->note, $staff?->userId, $cancelUntil?->format(Clock::DB_FORMAT), $now,
            ]);
            $id = (int) $this->pdo->lastInsertId();
            if ($delivery !== null && $request !== null && $slot !== null && $order !== null) {
                $delivery->createRequest($id, $input->date, $request, $slot, $order, $now);
                if ($accountCustomerId !== null) {
                    // Profile «Adresa pro doručení» (W-M26): the first delivery fills an empty one.
                    Database::run($this->pdo, 'INSERT INTO customer_addresses (account_id, street, city, postcode, note, is_default, created_at)
                        SELECT a.id, ?, ?, ?, ?, 1, ? FROM customer_accounts a
                        WHERE a.customer_id = ? AND NOT EXISTS (SELECT 1 FROM customer_addresses x WHERE x.account_id = a.id)', [
                        $request->street, $order['zone']['city'], $order['zone']['postcode'], $request->note, $now, $accountCustomerId,
                    ]);
                }
            }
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
            // Staff may still change an order that is being baked; changed lines go back to
            // K upečení with a new version (queued workshop ticks on them become conflicts).
            if (!in_array($row['status'], OrderStatusSync::OPEN, true)) {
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
            $isDelivery = $row['fulfilment'] === 'delivery';
            if ($isDelivery && (array_key_exists('windowId', $body) || $date->format('Y-m-d') !== $row['pickup_date'])) {
                $fields['date'] = 'U doručení den ani čas nezměníte. Nejdřív doručení odmítněte (jen osobně), pak rezervaci přesuňte.';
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
                $isDelivery ? null : $windowId,
                false,
                $id,
                true,
                array_column($oldItems, 'productId'),
                $isDelivery ? [] : [(int) $row['window_id']]
            );
            $overbook = ($body['allowWindowOverbook'] ?? false) === true || !$moved;
            $this->assertFits($check, new ReservationInput($date, $windowId, $items, $name, $email, $phone, $note, $overbook), false);
            // A delivery keeps its slot (window_id NULL, window_start/end = the slot).
            $time = $isDelivery ? ['start' => (string) $row['window_start'], 'end' => (string) $row['window_end']] : $check->window;
            \assert($time !== null);

            $now = $this->clock->nowDb();
            $customerId = (int) $row['customer_id'];
            if ($email !== $row['customer_email'] || $phone !== $row['customer_phone'] || $name !== $row['customer_name']) {
                $customerId = $this->customers->upsert($name, $email, $phone, $now);
            }
            $prices = [];
            foreach ($oldItems as $old) {
                $prices[$old['productId']] = $old['unitPriceCzk'];
            }
            $total = $this->syncItems($id, $check, $prices);
            $pieces = $check->pieces();
            $cancelUntil = $isDelivery && $this->delivery !== null
                ? $this->delivery->cancelUntil($date, $time['start'], $pieces, $total)
                : $this->calendar->cancelUntil($date, $time['start'], $pieces, $total);
            Database::run($this->pdo, 'UPDATE reservations SET customer_id = ?, customer_name = ?, customer_email = ?, customer_phone = ?,
                    pickup_date = ?, window_id = ?, window_start = ?, window_end = ?, total_czk = ?, item_count = ?, note = ?,
                    cancel_until = ?, updated_at = ? WHERE id = ?', [
                $customerId, $name, $email, $phone, $date->format('Y-m-d'), $isDelivery ? null : $windowId, $time['start'], $time['end'],
                $total, $pieces, $note, $cancelUntil?->format(Clock::DB_FORMAT), $now, $id,
            ]);
            if ($isDelivery) {
                $this->delivery?->refreshFee($id, $total, $now);
            }
            $this->repo->addHistory($id, (string) $row['status'], (string) $row['status'], 'edit', 'staff', $staff->userId, null, $now);
            (new OrderStatusSync($this->pdo, $this->clock, $this->repo, $this->emails))->sync($this->repo->get($id, true), $staff->userId);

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
            if ($row['fulfilment'] === 'delivery') {
                throw new ApiError(409, 'not_editable', 'Objednávku s doručením upravíme po telefonu. Zavolejte nám prosím.');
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
            $this->syncItems($id, $check, $prices);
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
            // The website knows Nová/Potvrzená/Vyzvednutá/Zrušená; baking stages come as `stage`.
            'status' => in_array($row['status'], ['in_production', 'ready'], true) ? 'confirmed' : $row['status'],
            'stage' => in_array($row['status'], ['in_production', 'ready'], true) ? $row['status'] : null,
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
            'fulfilment' => $row['fulfilment'],
            'delivery' => $this->deliveryView($row),
        ];
    }

    /**
     * «Doručení čeká na potvrzení» (W-M17) and the same in the profile; null for pickup. A declined
     * request («jen osobně») turned the order into pickup but stays visible: «Jen k vyzvednutí».
     *
     * @param array<string, mixed> $row
     * @return array<string, mixed>|null
     */
    private function deliveryView(array $row): ?array
    {
        if ($this->deliveries === null || $this->delivery === null) {
            return null;
        }
        $request = $this->deliveries->forReservation((int) $row['id']);
        if ($request === null || ($row['fulfilment'] !== 'delivery' && $request['status'] !== 'declined')) {
            return null;
        }

        return DeliveryRepository::publicView($request, (int) $row['total_czk'], $this->delivery->rules()->replyHours);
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

    /**
     * Writes the edited cart onto the existing rows instead of replacing them, so item ids,
     * parts and production progress survive an edit. A line whose quantity changes goes
     * back to K upečení and gets a new version; a change is taken from (or added to) the
     * newest row of a split line. Lines no longer in the cart are deleted.
     *
     * @param array<int, int> $keepPrices product id → price already in the order
     * @return int total in CZK
     */
    private function syncItems(int $id, CartCheck $check, array $keepPrices): int
    {
        $byProduct = [];
        foreach (Database::all($this->pdo, 'SELECT id, product_id, qty FROM reservation_items WHERE reservation_id = ? ORDER BY id FOR UPDATE', [$id]) as $r) {
            $byProduct[(int) $r['product_id']][] = ['id' => (int) $r['id'], 'qty' => (int) $r['qty']];
        }
        $insert = $this->pdo->prepare('INSERT INTO reservation_items (reservation_id, product_id, product_name_snapshot, unit_price_snapshot, qty) VALUES (?, ?, ?, ?, ?)');
        $reset = $this->pdo->prepare('UPDATE reservation_items SET qty = ?, version = version + 1, progress_status = \'to_bake\', done_by = NULL,
            done_by_name = NULL, done_at = NULL WHERE id = ?');
        $total = 0;
        foreach ($check->lines as $line) {
            $productId = (int) $line['productId'];
            $qty = (int) $line['qty'];
            $price = $keepPrices[$productId] ?? $line['unitPriceCzk'];
            $total += $price * $qty;
            $rows = $byProduct[$productId] ?? [];
            unset($byProduct[$productId]);
            if ($rows === []) {
                $insert->execute([$id, $productId, (string) $line['name'], $price, $qty]);
                continue;
            }
            $delta = $qty - array_sum(array_column($rows, 'qty'));
            if ($delta > 0) {
                $last = $rows[count($rows) - 1];
                $reset->execute([$last['qty'] + $delta, $last['id']]);
            }
            for ($i = count($rows) - 1; $delta < 0 && $i >= 0; $i--) {
                if ($rows[$i]['qty'] <= -$delta && count($rows) > 1 && $i > 0) {
                    Database::run($this->pdo, 'DELETE FROM reservation_items WHERE id = ?', [$rows[$i]['id']]);
                    $delta += $rows[$i]['qty'];
                    continue;
                }
                $reset->execute([$rows[$i]['qty'] + $delta, $rows[$i]['id']]);
                $delta = 0;
            }
        }
        $gone = [];
        foreach ($byProduct as $rows) {
            array_push($gone, ...array_column($rows, 'id'));
        }
        if ($gone !== []) {
            Database::run($this->pdo, 'DELETE FROM reservation_items WHERE id IN (' . Database::placeholders($gone) . ')', $gone);
        }

        return $total;
    }

    private function onWeb(int $productId): bool
    {
        return Database::run($this->pdo, 'SELECT 1 FROM products p WHERE p.id = ? AND ' . ProductService::ON_WEB, [$productId])->fetch() !== false;
    }

    /** @param list<array<string, mixed>> $items */
    private static function itemKey(array $items): string
    {
        $pairs = array_map(static fn(array $i): string => $i['productId'] . 'x' . $i['qty'], $items);
        sort($pairs);

        return implode(',', $pairs);
    }
}
