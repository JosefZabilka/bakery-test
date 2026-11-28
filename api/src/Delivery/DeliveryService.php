<?php

declare(strict_types=1);

namespace Bakery\Delivery;

use Bakery\Audit\AuditLog;
use Bakery\Auth\StaffSession;
use Bakery\Http\ApiError;
use Bakery\Pickup\PickupCalendar;
use Bakery\Production\OrderStatusSync;
use Bakery\Reservations\CartCheck;
use Bakery\Reservations\ReservationEmails;
use Bakery\Reservations\ReservationRepository;
use Bakery\Support\Clock;
use Bakery\Support\Database;
use Bakery\Support\RateLimiter;
use Bakery\Support\Settings;

/**
 * Delivery requests (phase 6): the website's rules, address check and slots, the checks of a
 * delivery reservation (called inside its transaction) and the staff steps Přijmout /
 * Odmítnout, jen osobně / Na cestě / Doručeno with E03, E07, E05 and E08.
 *
 * @phpstan-import-type Request from DeliveryRepository
 */
final class DeliveryService
{
    public const CHECK_RATE_MAX = 30;
    public const CHECK_RATE_WINDOW = 600;

    public function __construct(
        private readonly \PDO $pdo,
        private readonly Clock $clock,
        private readonly Settings $settings,
        private readonly PickupCalendar $calendar,
        private readonly DeliveryRepository $repo,
        private readonly ReservationRepository $reservations,
        private readonly ReservationEmails $emails,
        private readonly AuditLog $audit,
        private readonly RateLimiter $rateLimiter,
    ) {}

    public function rules(): DeliveryRules
    {
        return DeliveryRules::fromSettings($this->settings);
    }

    // Website -----------------------------------------------------------------

    /**
     * GET /public/delivery (also `delivery` of /public/settings).
     *
     * @return array<string, mixed>
     */
    public function publicRules(): array
    {
        $rules = $this->rules();
        $area = array_values(array_filter($this->repo->zones(), static fn(array $z): bool => $z['distanceKm'] <= $rules->areaKm));

        return $rules->publicArray($this->calendar->today(), $this->repo->deliversOn($this->calendar)) + [
            // Where we deliver (Q18): postcodes/streets within the radius, no geocoding.
            'area' => array_map(static fn(array $z): array => ['postcode' => $z['postcode'], 'street' => $z['street'], 'city' => $z['city']], $area),
        ];
    }

    /**
     * POST /public/delivery/check-address {street, city, postcode}.
     *
     * @param array<string, mixed> $body
     * @return array<string, mixed>
     */
    public function checkAddress(array $body, string $ip): array
    {
        $this->rateLimiter->hit('delivery-check:' . $ip, self::CHECK_RATE_MAX, self::CHECK_RATE_WINDOW);
        $fields = [];
        $address = \Bakery\Account\AccountService::address($body, $fields);
        unset($fields['address.note']);
        if ($fields !== [] || $address === null) {
            throw ApiError::validation(array_combine(array_map(static fn(string $k): string => substr($k, 8), array_keys($fields)), $fields));
        }

        return $this->area($address['street'], $address['postcode']);
    }

    /**
     * @return array{inArea: bool, reason: string|null, distanceKm: float|null, city: string|null, message: string|null}
     */
    public function area(string $street, string $postcode): array
    {
        $rules = $this->rules();
        $zone = $this->repo->zoneFor($street, $postcode);
        if ($zone === null) {
            return ['inArea' => false, 'reason' => 'not_listed', 'distanceKm' => null, 'city' => null,
                'message' => 'Na tuto adresu zatím nevozíme. Objednávku si můžete vyzvednout v prodejně.'];
        }
        if ($zone['distanceKm'] > $rules->areaKm) {
            return ['inArea' => false, 'reason' => 'too_far', 'distanceKm' => $zone['distanceKm'], 'city' => $zone['city'],
                'message' => 'Vozíme do ' . $rules->areaKm . ' km od prodejny. Objednávku si můžete vyzvednout v prodejně.'];
        }

        return ['inArea' => true, 'reason' => null, 'distanceKm' => $zone['distanceKm'], 'city' => $zone['city'], 'message' => null];
    }

    /**
     * GET /public/delivery-slots?date=: the day's 1-hour slots with free places.
     *
     * @return array<string, mixed>
     */
    public function daySlots(\DateTimeImmutable $date): array
    {
        $reason = $this->dayUnavailable($date);
        $slots = $reason === null || $reason === 'full' ? $this->repo->slots($date) : [];
        if ($reason === null && array_sum(array_column($slots, 'free')) === 0) {
            $reason = 'full';
        }
        $rules = $this->rules();

        return [
            'date' => $date->format('Y-m-d'),
            'available' => $reason === null,
            'reason' => $reason,
            'orderDeadline' => $rules->orderDeadline($date)->format(DATE_ATOM),
            'slots' => array_map(static fn(array $s): array => [
                'id' => $s['id'], 'start' => $s['start'], 'end' => $s['end'], 'capacity' => $s['capacity'], 'free' => $s['free'],
                'state' => $s['free'] === 0 ? 'full' : 'free',
            ], $slots),
        ];
    }

    /**
     * Why a delivery can't be requested for the day right now, or null.
     * disabled | paused | out_of_range | closed | deadline_passed | no_slots (| full from daySlots)
     */
    public function dayUnavailable(\DateTimeImmutable $date): ?string
    {
        $rules = $this->rules();
        $today = $this->calendar->today();
        $last = $today->modify('+' . $this->calendar->rules()->daysAhead . ' days');

        return match (true) {
            !$rules->enabled => 'disabled',
            $rules->pausedOn($date) => 'paused',
            $date <= $today || $date > $last => 'out_of_range',
            !$this->calendar->openState($date)['open'] => 'closed',
            $this->clock->now() >= $rules->orderDeadline($date) || !$this->calendar->isBookable($date) => 'deadline_passed',
            $this->repo->slots($date) === [] => 'no_slots',
            default => null,
        };
    }

    // Delivery reservation (inside ReservationService::create's transaction) ---------

    /** 409 when the day can't take delivery requests. */
    public function assertDay(\DateTimeImmutable $date): void
    {
        $reason = $this->dayUnavailable($date);
        if ($reason === null) {
            return;
        }
        $rules = $this->rules();
        [$code, $message] = match ($reason) {
            'disabled' => ['delivery_unavailable', 'Doručení teď nenabízíme. Objednávku si můžete vyzvednout v prodejně.'],
            'paused' => ['delivery_paused', $rules->pausedMessage !== '' ? $rules->pausedMessage : 'Doručení je dočasně nedostupné. Objednávku si můžete vyzvednout v prodejně.'],
            'deadline_passed' => ['delivery_deadline_passed', 'Doručení na tento den už objednat nejde. Vyberte prosím pozdější den nebo vyzvednutí.'],
            default => ['delivery_day_unavailable', 'Na tento den nevozíme. Vyberte prosím jiný den.'],
        };
        throw new ApiError(409, $code, $message, [], ['reason' => $reason, 'delivery' => $this->rules()->publicArray($this->calendar->today(), $this->repo->deliversOn($this->calendar))]);
    }

    /**
     * Locks the slot row and checks a free place (after the products and windows locks).
     *
     * @return array{id: int, start: string, end: string}
     */
    public function lockSlot(int $slotId, \DateTimeImmutable $date): array
    {
        Database::run($this->pdo, 'SELECT id FROM delivery_slots WHERE id = ? FOR UPDATE', [$slotId]);
        foreach ($this->repo->slots($date) as $slot) {
            if ($slot['id'] === $slotId) {
                if ($slot['free'] === 0) {
                    throw new ApiError(409, 'slot_full', 'Vybraný čas doručení je mezitím plný. Vyberte prosím jiný.', [], ['slots' => $this->daySlots($date)['slots']]);
                }

                return ['id' => $slot['id'], 'start' => $slot['start'], 'end' => $slot['end']];
            }
        }
        throw ApiError::validation(['delivery.slotId' => 'Tento čas doručení v daný den není.']);
    }

    /**
     * Area and minimum, on the checked cart. Returns the zone and the fee.
     *
     * @return array{zone: array{id: int, distanceKm: float}, feeCzk: int}
     */
    public function assertOrder(DeliveryInput $input, CartCheck $check): array
    {
        $area = $this->area($input->street, $input->postcode);
        if (!$area['inArea']) {
            throw new ApiError(422, 'out_of_area', (string) $area['message'], ['delivery.address.postcode' => (string) $area['message']], ['area' => $area]);
        }
        $rules = $this->rules();
        $total = $check->totalCzk();
        $missing = $rules->missingFor($total);
        if ($missing > 0) {
            throw new ApiError(409, 'below_minimum', 'Doručení je od ' . $rules->minOrderCzk . ' Kč. Přidejte ještě zboží za ' . $missing . ' Kč.', [], [
                'minOrderCzk' => $rules->minOrderCzk, 'missingCzk' => $missing, 'cart' => $check->toArray(),
            ]);
        }
        $zone = $this->repo->zoneFor($input->street, $input->postcode);
        \assert($zone !== null);

        return ['zone' => ['id' => $zone['id'], 'distanceKm' => $zone['distanceKm']], 'feeCzk' => $rules->feeFor($total)];
    }

    /**
     * Self-cancel deadline of a delivery order: the delivery rule, never later than the
     * general one (pickup + large-order rules, slot start). NULL when self-cancel is off.
     */
    public function cancelUntil(\DateTimeImmutable $date, string $slotStart, int $pieces, int $totalCzk): ?\DateTimeImmutable
    {
        $general = $this->calendar->cancelUntil($date, $slotStart, $pieces, $totalCzk);
        if ($general === null) {
            return null;
        }

        return min($general, $this->rules()->cancelDeadline($date)->setTimezone(new \DateTimeZone('UTC')));
    }

    /**
     * @param array{id: int, start: string, end: string} $slot
     * @param array{zone: array{id: int, distanceKm: float}, feeCzk: int} $order
     */
    public function createRequest(int $reservationId, \DateTimeImmutable $date, DeliveryInput $input, array $slot, array $order, string $nowDb): void
    {
        Database::run($this->pdo, 'INSERT INTO delivery_requests (reservation_id, street, city, postcode, zone_id, distance_km, note, slot_id, delivery_date,
                slot_start, slot_end, fee_czk, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, \'pending\', ?)', [
            $reservationId, $input->street, $input->city, $input->postcode, $order['zone']['id'], $order['zone']['distanceKm'], $input->note,
            $slot['id'], $date->format('Y-m-d'), $slot['start'], $slot['end'], $order['feeCzk'], $nowDb,
        ]);
    }

    /** After a staff edit of a delivery order: the fee follows the new goods total («zdarma od»). */
    public function refreshFee(int $reservationId, int $totalCzk, string $nowDb): void
    {
        Database::run($this->pdo, 'UPDATE delivery_requests SET fee_czk = ?, updated_at = ? WHERE reservation_id = ?', [
            $this->rules()->feeFor($totalCzk), $nowDb, $reservationId,
        ]);
    }

    // Admin ---------------------------------------------------------------------

    /**
     * GET /admin/delivery-requests?status=pending|accepted|declined|all&date=
     *
     * @param array<string, mixed> $query
     * @return array<string, mixed>
     */
    public function requests(array $query): array
    {
        $status = $query['status'] ?? 'pending';
        if (!in_array($status, ['pending', 'accepted', 'declined', 'all'], true)) {
            throw ApiError::validation(['status' => 'Stav je pending, accepted, declined nebo all.']);
        }
        $where = 'r.status IN (' . Database::placeholders(PickupCalendar::ACTIVE) . ')';
        $params = PickupCalendar::ACTIVE;
        if (isset($query['date'])) {
            $where .= ' AND d.delivery_date = ?';
            $params[] = PickupCalendar::parseDate($query['date'])->format('Y-m-d');
        } elseif ($status !== 'pending') {
            $where .= ' AND d.delivery_date >= ?';
            $params[] = $this->calendar->today()->format('Y-m-d');
        }
        $counts = ['pending' => 0, 'accepted' => 0, 'declined' => 0];
        foreach (Database::all($this->pdo, "SELECT d.status, COUNT(*) AS n FROM delivery_requests d JOIN reservations r ON r.id = d.reservation_id
                WHERE {$where} GROUP BY d.status", $params) as $c) {
            $counts[(string) $c['status']] = (int) $c['n'];
        }
        if ($status !== 'all') {
            $where .= ' AND d.status = ?';
            $params[] = $status;
        }
        $rows = Database::all($this->pdo, "SELECT d.*, r.number, r.customer_name, r.customer_phone, r.total_czk, r.item_count, r.status AS order_status
            FROM delivery_requests d JOIN reservations r ON r.id = d.reservation_id
            WHERE {$where} ORDER BY d.delivery_date, d.slot_start, d.created_at LIMIT 200", $params);
        $replyHours = $this->rules()->replyHours;
        $now = $this->clock->now();

        return [
            'status' => $status,
            'requests' => array_map(static function (array $r) use ($replyHours, $now): array {
                $replyBy = DeliveryRepository::replyBy($r, $replyHours);

                return [
                    'reservationId' => (int) $r['reservation_id'],
                    'number' => (int) $r['number'],
                    'customerName' => $r['customer_name'],
                    'customerPhone' => $r['customer_phone'],
                    'orderStatus' => $r['order_status'],
                    'date' => $r['delivery_date'],
                    'pieces' => (int) $r['item_count'],
                    'totalCzk' => (int) $r['total_czk'],
                    'payableCzk' => (int) $r['total_czk'] + (int) $r['fee_czk'],
                    'address' => ['street' => $r['street'], 'city' => $r['city'], 'postcode' => $r['postcode']],
                    'distanceKm' => $r['distance_km'] === null ? null : (float) $r['distance_km'],
                    'note' => $r['note'],
                    'createdAt' => ReservationRepository::iso((string) $r['created_at']),
                    'replyBy' => $r['status'] === 'pending' ? $replyBy : null,
                    'overdue' => $r['status'] === 'pending' && $replyBy !== null && new \DateTimeImmutable($replyBy) < $now,
                ] + DeliveryRepository::tag($r);
            }, $rows),
            'counts' => $counts,
        ];
    }

    /**
     * `delivery` block of the admin detail (D06), null for pickup orders.
     *
     * @param array<string, mixed> $row reservation row
     * @return array<string, mixed>|null
     */
    public function adminBlock(array $row): ?array
    {
        $r = $this->repo->forReservation((int) $row['id']);
        if ($r === null) {
            return null;
        }
        $names = [];
        $ids = array_values(array_filter([$r['decided_by'], $r['dispatched_by'], $r['delivered_by']], static fn($v): bool => $v !== null));
        if ($ids !== []) {
            foreach (Database::all($this->pdo, 'SELECT id, name FROM staff_users WHERE id IN (' . Database::placeholders($ids) . ')', $ids) as $s) {
                $names[(int) $s['id']] = (string) $s['name'];
            }
        }
        $staff = static fn($id): ?array => $id === null ? null : ['id' => (int) $id, 'name' => $names[(int) $id] ?? null];
        $open = in_array($row['status'], OrderStatusSync::OPEN, true);
        $isDelivery = $row['fulfilment'] === 'delivery';
        $stage = DeliveryRepository::stage($r);
        $today = $this->calendar->today()->format('Y-m-d') === $row['pickup_date'];
        $rules = $this->rules();

        return DeliveryRepository::publicView($r, (int) $row['total_czk'], $rules->replyHours) + [
            'distanceKm' => $r['distance_km'] === null ? null : (float) $r['distance_km'],
            'decidedBy' => $staff($r['decided_by']),
            'decidedAt' => ReservationRepository::iso($r['decided_at'] === null ? null : (string) $r['decided_at']),
            'declineReason' => $r['decline_reason'],
            'dispatchedAt' => ReservationRepository::iso($r['dispatched_at'] === null ? null : (string) $r['dispatched_at']),
            'dispatchedBy' => $staff($r['dispatched_by']),
            'deliveredBy' => $staff($r['delivered_by']),
            'windowMinutes' => $rules->windowMinutes,
            'actions' => [
                'accept' => $open && $isDelivery && $r['status'] === 'pending',
                'decline' => $open && $isDelivery && in_array($stage, ['pending', 'accepted'], true),
                'dispatch' => $open && $isDelivery && in_array($stage, ['accepted', 'on_the_way'], true) && $today && $row['status'] !== 'new',
                'delivered' => $open && $isDelivery && in_array($stage, ['accepted', 'on_the_way'], true) && $row['status'] !== 'new',
            ],
        ];
    }

    /**
     * Tags for list rows, one query.
     *
     * @param list<int> $reservationIds
     * @return array<int, array<string, mixed>>
     */
    public function tags(array $reservationIds): array
    {
        return array_map(static fn(array $r): array => DeliveryRepository::tag($r), $this->repo->forReservations($reservationIds));
    }

    /** «Přijmout doručení»: Nová → Potvrzená, E03 Doručení potvrzeno. A repeated tap changes nothing. */
    public function accept(int $id, StaffSession $staff, string $ip): void
    {
        Database::retryingTransaction($this->pdo, function () use ($id, $staff, $ip): void {
            [$row, $request] = $this->lockOpen($id);
            if ($request['status'] === 'accepted') {
                return;
            }
            if ($request['status'] !== 'pending') {
                throw new ApiError(409, 'delivery_decided', 'O žádosti už je rozhodnuto. Obnovte stránku.');
            }
            $now = $this->clock->nowDb();
            Database::run($this->pdo, 'UPDATE delivery_requests SET status = \'accepted\', decided_by = ?, decided_at = ?, updated_at = ? WHERE id = ?', [
                $staff->userId, $now, $now, $request['id'],
            ]);
            $to = $row['status'] === 'new' ? 'confirmed' : (string) $row['status'];
            Database::run($this->pdo, 'UPDATE reservations SET status = ?, updated_at = ? WHERE id = ?', [$to, $now, $id]);
            $this->reservations->addHistory($id, (string) $row['status'], $to, 'delivery_accept', 'staff', $staff->userId, null, $now);
            $this->audit->record($staff->userId, 'delivery.accept', 'reservation', $id, ['delivery' => 'pending', 'status' => $row['status']], ['delivery' => 'accepted', 'status' => $to], $ip);
            $after = $this->reservations->get($id);
            $this->emails->deliveryConfirmed($after, $this->reservations->items([$id])[$id]);
        });
    }

    /**
     * «Odmítnout, jen osobně»: the order stays, as a pickup order in a window of the same day
     * (`windowId`, else the window around the slot's start, else the day's first); E07 tells
     * the customer. The window may be overbooked (staff decision).
     *
     * @param array<string, mixed> $body {reason?, windowId?}
     */
    public function decline(int $id, array $body, StaffSession $staff, string $ip): void
    {
        $reason = $body['reason'] ?? null;
        if ($reason !== null && (!is_string($reason) || mb_strlen(trim($reason)) > 300)) {
            throw ApiError::validation(['reason' => 'Důvod může mít nejvýš 300 znaků.']);
        }
        $reason = is_string($reason) && trim($reason) !== '' ? trim($reason) : null;
        $windowId = $body['windowId'] ?? null;
        if ($windowId !== null && (!is_int($windowId) || $windowId <= 0)) {
            throw ApiError::validation(['windowId' => 'Vyberte čas vyzvednutí.']);
        }

        Database::retryingTransaction($this->pdo, function () use ($id, $reason, $windowId, $staff, $ip): void {
            [$row, $request] = $this->lockOpen($id);
            $stage = DeliveryRepository::stage($request);
            if ($request['status'] === 'declined') {
                return;
            }
            if (!in_array($stage, ['pending', 'accepted'], true)) {
                throw new ApiError(409, 'delivery_on_the_way', 'Objednávka už je na cestě, doručení nejde odmítnout.');
            }
            $date = PickupCalendar::parseDate($row['pickup_date']);
            $windows = $this->calendar->windows($date, $id);
            $window = null;
            foreach ($windows as $w) {
                if ($windowId !== null ? $w['id'] === $windowId : ($w['start'] <= substr((string) $row['window_start'], 0, 5) && substr((string) $row['window_start'], 0, 5) < $w['end'])) {
                    $window = $w;
                }
            }
            if ($windowId !== null && $window === null) {
                throw ApiError::validation(['windowId' => 'Tento čas vyzvednutí v daný den není.']);
            }
            $window ??= $windows[0] ?? null;
            if ($window === null) {
                throw new ApiError(409, 'no_pickup_window', 'V tento den nemáte žádný čas vyzvednutí. Domluvte se se zákazníkem a rezervaci přesuňte nebo zrušte.');
            }
            $now = $this->clock->nowDb();
            $to = $row['status'] === 'new' ? 'confirmed' : (string) $row['status'];
            $cancelUntil = $this->calendar->cancelUntil($date, $window['start'], (int) $row['item_count'], (int) $row['total_czk']);
            Database::run($this->pdo, 'UPDATE delivery_requests SET status = \'declined\', decided_by = ?, decided_at = ?, decline_reason = ?, updated_at = ? WHERE id = ?', [
                $staff->userId, $now, $reason, $now, $request['id'],
            ]);
            Database::run($this->pdo, 'UPDATE reservations SET fulfilment = \'pickup\', window_id = ?, window_start = ?, window_end = ?, status = ?,
                cancel_until = ?, updated_at = ? WHERE id = ?', [
                $window['id'], $window['start'], $window['end'], $to, $cancelUntil?->format(Clock::DB_FORMAT), $now, $id,
            ]);
            $this->reservations->addHistory($id, (string) $row['status'], $to, 'delivery_decline', 'staff', $staff->userId, $reason, $now);
            $this->audit->record($staff->userId, 'delivery.decline', 'reservation', $id, ['delivery' => $request['status'], 'fulfilment' => 'delivery'], [
                'delivery' => 'declined', 'fulfilment' => 'pickup', 'window' => $window['start'] . '–' . $window['end'], 'reason' => $reason,
            ], $ip);
            $after = $this->reservations->get($id);
            $this->emails->deliveryDeclined($after, $this->reservations->items([$id])[$id], $reason, $this->calendar->rules()->selfCancelEnabled);
        });
    }

    /**
     * «Na cestě» on the delivery day: expected arrival from `etaFrom` (HH:MM, default now
     * rounded up to 5 min) for windowMinutes; E05. Sending a new etaFrom updates the window
     * and tells the customer again; a repeated tap without one changes nothing.
     *
     * @param array<string, mixed> $body {etaFrom?}
     */
    public function dispatch(int $id, array $body, StaffSession $staff, string $ip): void
    {
        $etaFrom = $body['etaFrom'] ?? null;
        if ($etaFrom !== null && (!is_string($etaFrom) || !preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $etaFrom))) {
            throw ApiError::validation(['etaFrom' => 'Zadejte čas ve tvaru HH:MM.']);
        }
        Database::retryingTransaction($this->pdo, function () use ($id, $etaFrom, $staff, $ip): void {
            [$row, $request] = $this->lockOpen($id);
            $stage = DeliveryRepository::stage($request);
            if (!in_array($stage, ['accepted', 'on_the_way'], true) || $row['status'] === 'new') {
                throw new ApiError(409, 'delivery_not_accepted', 'Na cestu může jen přijaté doručení.');
            }
            if ($row['pickup_date'] !== $this->calendar->today()->format('Y-m-d')) {
                throw new ApiError(409, 'not_delivery_day', 'Na cestu ji označíte v den doručení.');
            }
            if ($stage === 'on_the_way' && $etaFrom === null) {
                return;
            }
            $local = $this->clock->local();
            if ($etaFrom === null) {
                $minutes = (int) $local->format('i');
                $from = $local->setTime((int) $local->format('G'), 0)->modify('+' . (int) (ceil($minutes / 5) * 5) . ' minutes');
            } else {
                $from = PickupCalendar::at($local, 0, $etaFrom);
            }
            $to = $from->modify('+' . $this->rules()->windowMinutes . ' minutes');
            $utc = new \DateTimeZone('UTC');
            $now = $this->clock->nowDb();
            Database::run($this->pdo, 'UPDATE delivery_requests SET dispatched_at = COALESCE(dispatched_at, ?), dispatched_by = ?, eta_from = ?, eta_to = ?, updated_at = ? WHERE id = ?', [
                $now, $staff->userId, $from->setTimezone($utc)->format(Clock::DB_FORMAT), $to->setTimezone($utc)->format(Clock::DB_FORMAT), $now, $request['id'],
            ]);
            $window = $from->format('G:i') . '–' . $to->format('G:i');
            $this->reservations->addHistory($id, (string) $row['status'], (string) $row['status'], 'delivery_dispatch', 'staff', $staff->userId, 'Dorazí ' . $window, $now);
            $this->audit->record($staff->userId, 'delivery.dispatch', 'reservation', $id, null, ['eta' => $window], $ip);
            $updated = $this->repo->forReservation($id);
            \assert($updated !== null);
            $this->emails->onTheWay($this->reservations->get($id), $updated);
        });
    }

    /**
     * «Doručeno»: the order is handed over at the door (status Vydaná, history `delivered`),
     * E08 held like after «Vydat», so the 15-minute undo withdraws it.
     */
    public function delivered(int $id, StaffSession $staff, string $ip): void
    {
        Database::retryingTransaction($this->pdo, function () use ($id, $staff, $ip): void {
            $row = $this->reservations->get($id, true);
            $request = $this->repo->forReservation($id, true);
            if ($request === null || $row['fulfilment'] !== 'delivery') {
                throw new ApiError(409, 'not_delivery', 'Tato rezervace se nedoručuje.');
            }
            if ($row['status'] === 'picked_up' && $request['delivered_at'] !== null) {
                return;
            }
            if (!in_array($row['status'], OrderStatusSync::OPEN, true)) {
                throw new ApiError(409, 'invalid_transition', 'Rezervace je v jiném stavu. Obnovte stránku.');
            }
            if ($request['status'] !== 'accepted' || $row['status'] === 'new') {
                throw new ApiError(409, 'delivery_not_accepted', 'Doručit jde jen přijaté doručení.');
            }
            $now = $this->clock->nowDb();
            Database::run($this->pdo, 'UPDATE delivery_requests SET delivered_at = ?, delivered_by = ?, updated_at = ? WHERE id = ?', [$now, $staff->userId, $now, $request['id']]);
            Database::run($this->pdo, 'UPDATE reservations SET status = \'picked_up\', updated_at = ? WHERE id = ?', [$now, $id]);
            $this->reservations->addHistory($id, (string) $row['status'], 'picked_up', 'delivered', 'staff', $staff->userId, null, $now);
            $this->audit->record($staff->userId, 'reservation.delivered', 'reservation', $id, ['status' => $row['status']], ['status' => 'picked_up'], $ip);
            $after = $this->reservations->get($id);
            $this->emails->readyWithdrawn($after);
            $this->emails->thanks($after);
        });
    }

    /**
     * @return array{0: array<string, mixed>, 1: Request}
     */
    private function lockOpen(int $id): array
    {
        $row = $this->reservations->get($id, true);
        $request = $this->repo->forReservation($id, true);
        if ($request === null) {
            throw new ApiError(409, 'not_delivery', 'Tato rezervace nemá žádost o doručení.');
        }
        if (!in_array($row['status'], OrderStatusSync::OPEN, true)) {
            throw new ApiError(409, 'invalid_transition', 'Vyzvednutou ani zrušenou rezervaci nejde měnit.');
        }

        return [$row, $request];
    }
}
