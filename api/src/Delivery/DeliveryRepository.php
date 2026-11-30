<?php

declare(strict_types=1);

namespace Bakery\Delivery;

use Bakery\Pickup\PickupCalendar;
use Bakery\Reservations\ReservationRepository;
use Bakery\Support\Database;

/**
 * Reads of the delivery tables: slots with their load, the area list (PSČ + Obec) and the requests
 * (one query per kind for lists, no N+1).
 *
 * @phpstan-type Slot array{id: int, weekday: int, start: string, end: string, capacity: int, used: int, free: int}
 * @phpstan-type Request array<string, mixed>
 */
final class DeliveryRepository
{
    /** Request statuses that hold a slot place (while the order itself is active). */
    public const HOLDING = ['pending', 'accepted'];

    public function __construct(private readonly \PDO $pdo) {}

    /**
     * Active slots of the day's weekday with the number of held places.
     *
     * @return list<Slot>
     */
    public function slots(\DateTimeImmutable $date, ?int $excludeReservationId = null): array
    {
        $rows = Database::all($this->pdo, 'SELECT s.id, s.weekday, s.start_time, s.end_time, s.capacity,
                (SELECT COUNT(*) FROM delivery_requests d JOIN reservations r ON r.id = d.reservation_id
                    WHERE d.slot_id = s.id AND d.delivery_date = ? AND d.status IN (' . Database::placeholders(self::HOLDING) . ')
                    AND r.status IN (' . Database::placeholders(PickupCalendar::ACTIVE) . ') AND r.id <> ?) AS used
            FROM delivery_slots s WHERE s.weekday = ? AND s.deleted_at IS NULL ORDER BY s.start_time', [
            $date->format('Y-m-d'), ...self::HOLDING, ...PickupCalendar::ACTIVE, ...[$excludeReservationId ?? 0, (int) $date->format('N')],
        ]);

        return array_map(static fn(array $r): array => [
            'id' => (int) $r['id'],
            'weekday' => (int) $r['weekday'],
            'start' => substr((string) $r['start_time'], 0, 5),
            'end' => substr((string) $r['end_time'], 0, 5),
            'capacity' => (int) $r['capacity'],
            'used' => (int) $r['used'],
            'free' => max(0, (int) $r['capacity'] - (int) $r['used']),
        ], $rows);
    }

    /**
     * Is a date a delivery day (shop open that day and the weekday has slots)? Same test as the
     * website's `closed` / `no_slots` reasons; used for «Znovu vozíme od …».
     *
     * @return \Closure(\DateTimeImmutable): bool
     */
    public function deliversOn(PickupCalendar $calendar): \Closure
    {
        $weekdays = array_values(array_unique(array_map(static fn(array $s): int => $s['weekday'], $this->allSlots())));

        return static fn(\DateTimeImmutable $d): bool => in_array((int) $d->format('N'), $weekdays, true) && $calendar->openState($d)['open'];
    }

    /**
     * «Tento týden» (D11): requests for delivery days Mon–Sun of the week of $today, any order status.
     *
     * @return array{from: string, to: string, requests: int, accepted: int, declined: int, pending: int, topDeclineReason: string|null}
     */
    public function weekStats(\DateTimeImmutable $today): array
    {
        $from = $today->modify('-' . ((int) $today->format('N') - 1) . ' days')->format('Y-m-d');
        $to = PickupCalendar::parseDate($from)->modify('+6 days')->format('Y-m-d');
        $counts = ['pending' => 0, 'accepted' => 0, 'declined' => 0];
        foreach (Database::all($this->pdo, 'SELECT status, COUNT(*) AS n FROM delivery_requests WHERE delivery_date BETWEEN ? AND ? GROUP BY status', [$from, $to]) as $r) {
            if (isset($counts[$r['status']])) {
                $counts[$r['status']] = (int) $r['n'];
            }
        }
        $reason = Database::run($this->pdo, "SELECT decline_reason FROM delivery_requests WHERE delivery_date BETWEEN ? AND ? AND status = 'declined'
            AND decline_reason IS NOT NULL AND decline_reason <> '' GROUP BY decline_reason ORDER BY COUNT(*) DESC, MAX(decided_at) DESC LIMIT 1", [$from, $to])->fetchColumn();

        return [
            'from' => $from, 'to' => $to, 'requests' => $counts['pending'] + $counts['accepted'] + $counts['declined'],
            'pending' => $counts['pending'], 'accepted' => $counts['accepted'], 'declined' => $counts['declined'],
            'topDeclineReason' => is_string($reason) ? $reason : null,
        ];
    }

    /** @return list<array{id: int, weekday: int, start: string, end: string, capacity: int}> */
    public function allSlots(): array
    {
        return array_map(static fn(array $r): array => [
            'id' => (int) $r['id'], 'weekday' => (int) $r['weekday'], 'start' => substr((string) $r['start_time'], 0, 5),
            'end' => substr((string) $r['end_time'], 0, 5), 'capacity' => (int) $r['capacity'],
        ], Database::all($this->pdo, 'SELECT id, weekday, start_time, end_time, capacity FROM delivery_slots WHERE deleted_at IS NULL ORDER BY weekday, start_time'));
    }

    /**
     * «Kam vozíme» (T-1176): PSČ + Obec rows. The website gets them sorted by town (Czech
     * collation of the column, so «Ch» comes after «H»), then PSČ; the admin keeps its own order.
     *
     * @return list<array{id: int, postcode: string, city: string}>
     */
    public function areas(bool $byTown = true): array
    {
        return array_map(
            static fn(array $r): array => ['id' => (int) $r['id'], 'postcode' => (string) $r['postcode'], 'city' => (string) $r['city']],
            Database::all($this->pdo, 'SELECT id, postcode, city FROM delivery_zones ORDER BY ' . ($byTown ? 'city, postcode, id' : 'id'))
        );
    }

    /** @return array{id: int, postcode: string, city: string}|null */
    public function area(int $id): ?array
    {
        $row = Database::run($this->pdo, 'SELECT id, postcode, city FROM delivery_zones WHERE id = ?', [$id])->fetch();

        return is_array($row) ? ['id' => (int) $row['id'], 'postcode' => (string) $row['postcode'], 'city' => (string) $row['city']] : null;
    }

    public function areaCount(): int
    {
        return (int) Database::run($this->pdo, 'SELECT COUNT(*) FROM delivery_zones')->fetchColumn();
    }

    /**
     * Duplicate key of an area: PSČ digits + town without case, diacritics and extra spaces
     * («Brno-Žabovřesky» = «brno-zabovresky»). No intl needed (shared hosting may lack it).
     */
    public static function areaKey(string $postcode, string $city): string
    {
        $town = mb_strtolower(trim((string) preg_replace('/\s+/u', ' ', $city)));
        $town = strtr($town, [
            'á' => 'a', 'ä' => 'a', 'č' => 'c', 'ď' => 'd', 'é' => 'e', 'ě' => 'e', 'ë' => 'e', 'í' => 'i', 'ĺ' => 'l', 'ľ' => 'l', 'ň' => 'n',
            'ó' => 'o', 'ô' => 'o', 'ö' => 'o', 'ŕ' => 'r', 'ř' => 'r', 'š' => 's', 'ť' => 't', 'ú' => 'u', 'ů' => 'u', 'ü' => 'u', 'ý' => 'y', 'ž' => 'z',
        ]);

        return (string) preg_replace('/\s/', '', $postcode) . '|' . $town;
    }

    /** @return Request|null */
    public function forReservation(int $reservationId, bool $forUpdate = false): ?array
    {
        $row = Database::run($this->pdo, 'SELECT * FROM delivery_requests WHERE reservation_id = ?' . ($forUpdate ? ' FOR UPDATE' : ''), [$reservationId])->fetch();

        return is_array($row) ? $row : null;
    }

    /**
     * @param list<int> $reservationIds
     * @return array<int, Request> reservation id → request
     */
    public function forReservations(array $reservationIds): array
    {
        if ($reservationIds === []) {
            return [];
        }
        $out = [];
        foreach (Database::all($this->pdo, 'SELECT * FROM delivery_requests WHERE reservation_id IN (' . Database::placeholders($reservationIds) . ')', $reservationIds) as $r) {
            $out[(int) $r['reservation_id']] = $r;
        }

        return $out;
    }

    public function pendingCount(): int
    {
        return (int) Database::run($this->pdo, "SELECT COUNT(*) FROM delivery_requests d JOIN reservations r ON r.id = d.reservation_id
            WHERE d.status = 'pending' AND r.status IN (" . Database::placeholders(PickupCalendar::ACTIVE) . ')', PickupCalendar::ACTIVE)->fetchColumn();
    }

    /**
     * pending | accepted | on_the_way | delivered | declined: the one tag lists and badges show.
     *
     * @param Request $r
     */
    public static function stage(array $r): string
    {
        return match (true) {
            $r['status'] !== 'accepted' => (string) $r['status'],
            $r['delivered_at'] !== null => 'delivered',
            $r['dispatched_at'] !== null => 'on_the_way',
            default => 'accepted',
        };
    }

    /**
     * Short tag for list rows (Rezervace, workshop): no address.
     *
     * @param Request $r
     * @return array<string, mixed>
     */
    public static function tag(array $r): array
    {
        return [
            'status' => $r['status'],
            'stage' => self::stage($r),
            'slot' => ['start' => substr((string) $r['slot_start'], 0, 5), 'end' => substr((string) $r['slot_end'], 0, 5)],
            'feeCzk' => (int) $r['fee_czk'],
        ];
    }

    /**
     * Customer view (confirmation W-M17, profile, guest page).
     *
     * @param Request $r
     * @return array<string, mixed>
     */
    public static function publicView(array $r, int $totalCzk, int $replyHours): array
    {
        return self::tag($r) + [
            'address' => ['street' => $r['street'], 'city' => $r['city'], 'postcode' => $r['postcode']],
            'note' => $r['note'],
            'payableCzk' => $totalCzk + (int) $r['fee_czk'],
            'replyBy' => $r['status'] === 'pending' ? self::replyBy($r, $replyHours) : null,
            'eta' => self::eta($r),
            'deliveredAt' => ReservationRepository::iso($r['delivered_at'] === null ? null : (string) $r['delivered_at']),
        ];
    }

    /** @param Request $r */
    public static function replyBy(array $r, int $replyHours): ?string
    {
        $created = ReservationRepository::utc((string) $r['created_at']);

        return ReservationRepository::iso($created?->modify("+{$replyHours} hours")->format('Y-m-d H:i:s'));
    }

    /**
     * @param Request $r
     * @return array{from: string|null, to: string|null}|null
     */
    public static function eta(array $r): ?array
    {
        if ($r['eta_from'] === null) {
            return null;
        }

        return ['from' => ReservationRepository::iso((string) $r['eta_from']), 'to' => ReservationRepository::iso($r['eta_to'] === null ? null : (string) $r['eta_to'])];
    }
}
