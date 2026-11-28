<?php

declare(strict_types=1);

namespace Bakery\Pickup;

use Bakery\Http\ApiError;
use Bakery\Support\Clock;
use Bakery\Support\Database;
use Bakery\Support\Settings;

/**
 * Business calendar in Europe/Prague: open days, the 18:00-the-day-before order cutoff,
 * bookable days, pickup windows with their load, and the self-cancel deadline.
 * Every "today/tomorrow" decision is made here, on the server.
 */
final class PickupCalendar
{
    public const TZ = 'Europe/Prague';
    /** Statuses that hold stock and window capacity. */
    public const ACTIVE = ['new', 'confirmed', 'in_production', 'ready', 'picked_up'];

    public function __construct(
        private readonly \PDO $pdo,
        private readonly Clock $clock,
        private readonly Settings $settings,
    ) {}

    public function rules(): PickupRules
    {
        return PickupRules::fromSettings($this->settings);
    }

    public static function tz(): \DateTimeZone
    {
        return new \DateTimeZone(self::TZ);
    }

    /** Strict YYYY-MM-DD → local midnight, or a 422. */
    public static function parseDate(mixed $value, string $field = 'date'): \DateTimeImmutable
    {
        if (is_string($value) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $value)) {
            $date = \DateTimeImmutable::createFromFormat('!Y-m-d', $value, self::tz());
            if ($date !== false && $date->format('Y-m-d') === $value) {
                return $date;
            }
        }
        throw ApiError::validation([$field => 'Zadejte datum ve tvaru RRRR-MM-DD.']);
    }

    public function today(): \DateTimeImmutable
    {
        return $this->clock->local()->setTime(0, 0);
    }

    /** Local moment at HH:MM, $daysBefore days before $date (DST-safe: built from the calendar date). */
    public static function at(\DateTimeImmutable $date, int $daysBefore, string $hhmm): \DateTimeImmutable
    {
        [$h, $m] = array_map('intval', explode(':', $hhmm));
        $day = \DateTimeImmutable::createFromFormat('!Y-m-d', $date->format('Y-m-d'), self::tz());
        \assert($day instanceof \DateTimeImmutable);

        return $day->modify("-{$daysBefore} days")->setTime($h, $m);
    }

    /** Last moment to order for $date (exclusive): the cutoff time the day before. */
    public function orderDeadline(\DateTimeImmutable $date): \DateTimeImmutable
    {
        return self::at($date, 1, $this->rules()->cutoffTime);
    }

    /**
     * @return array{open: bool, reason: string|null, note: string|null}
     *   reason: closed_weekday | closed_day | no_windows
     */
    public function openState(\DateTimeImmutable $date): array
    {
        $ymd = $date->format('Y-m-d');
        $closed = Database::run($this->pdo, 'SELECT note FROM closed_days WHERE date = ?', [$ymd])->fetch();
        if (is_array($closed)) {
            return ['open' => false, 'reason' => 'closed_day', 'note' => $closed['note'] === null ? null : (string) $closed['note']];
        }
        $weekday = (int) $date->format('N');
        $hours = (int) Database::run($this->pdo, 'SELECT COUNT(*) FROM opening_hours WHERE weekday = ?', [$weekday])->fetchColumn();
        if ($hours === 0) {
            return ['open' => false, 'reason' => 'closed_weekday', 'note' => null];
        }
        $windows = (int) Database::run($this->pdo, 'SELECT COUNT(*) FROM pickup_windows WHERE weekday = ? AND deleted_at IS NULL', [$weekday])->fetchColumn();
        if ($windows === 0) {
            return ['open' => false, 'reason' => 'no_windows', 'note' => null];
        }

        return ['open' => true, 'reason' => null, 'note' => null];
    }

    /** Customers can still order for $date right now. */
    public function isBookable(\DateTimeImmutable $date): bool
    {
        $today = $this->today();
        $last = $today->modify('+' . $this->rules()->daysAhead . ' days');
        if ($date <= $today || $date > $last) {
            return false;
        }
        if ($this->clock->now() >= $this->orderDeadline($date)) {
            return false;
        }

        return $this->openState($date)['open'];
    }

    /** 409 when a customer can no longer order for the day (cutoff passed, closed, out of range). */
    public function assertBookable(\DateTimeImmutable $date): void
    {
        if (!$this->isBookable($date)) {
            throw new ApiError(409, 'day_unavailable', 'Na tento den už objednávky nepřijímáme. Vyberte prosím jiný den.');
        }
    }

    /** Staff (phone reservations, edits) may book any open day from today on, without the cutoff. */
    public function assertStaffBookable(\DateTimeImmutable $date): void
    {
        if ($date < $this->today()) {
            throw ApiError::validation(['date' => 'Den vyzvednutí už proběhl.']);
        }
        $state = $this->openState($date);
        if (!$state['open']) {
            throw ApiError::validation(['date' => 'V tento den máme zavřeno.']);
        }
    }

    /**
     * Customer-facing days: from tomorrow to today + days ahead (only open weekdays are listed;
     * exceptional closures and passed cutoffs are listed with their flag so tabs can show them).
     *
     * @return list<\DateTimeImmutable>
     */
    public function horizon(): array
    {
        $today = $this->today();
        $days = [];
        for ($i = 1; $i <= $this->rules()->daysAhead; $i++) {
            $days[] = $today->modify("+{$i} days");
        }

        return $days;
    }

    /**
     * Active windows of the day's weekday with the number of active reservations in each.
     *
     * @return list<array{id: int, start: string, end: string, capacity: int, used: int, free: int}>
     */
    public function windows(\DateTimeImmutable $date, ?int $excludeReservationId = null): array
    {
        $rows = Database::all($this->pdo, 'SELECT w.id, w.start_time, w.end_time, w.capacity,
                (SELECT COUNT(*) FROM reservations r WHERE r.window_id = w.id AND r.pickup_date = ?
                    AND r.status IN (' . Database::placeholders(self::ACTIVE) . ') AND r.id <> ?) AS used
            FROM pickup_windows w WHERE w.weekday = ? AND w.deleted_at IS NULL ORDER BY w.start_time', [
            $date->format('Y-m-d'), ...self::ACTIVE, ...[$excludeReservationId ?? 0, (int) $date->format('N')],
        ]);

        return array_map(static fn(array $r): array => [
            'id' => (int) $r['id'],
            'start' => substr((string) $r['start_time'], 0, 5),
            'end' => substr((string) $r['end_time'], 0, 5),
            'capacity' => (int) $r['capacity'],
            'used' => (int) $r['used'],
            'free' => max(0, (int) $r['capacity'] - (int) $r['used']),
        ], $rows);
    }

    /**
     * Self-cancel deadline (UTC) for an order, stored on the reservation at submit/edit.
     * Pickup rule and, for large orders, the large-order rule; the earliest wins. Never
     * after the start of the pickup window. NULL when self-cancel is switched off.
     */
    public function cancelUntil(\DateTimeImmutable $date, string $windowStart, int $pieces, int $totalCzk): ?\DateTimeImmutable
    {
        $rules = $this->rules();
        if (!$rules->selfCancelEnabled) {
            return null;
        }
        $candidates = [self::at($date, $rules->selfCancelDaysBefore, $rules->selfCancelTime)];
        if ($rules->isLarge($pieces, $totalCzk)) {
            $candidates[] = self::at($date, $rules->largeSelfCancelDaysBefore, $rules->largeSelfCancelTime);
        }
        $candidates[] = self::at($date, 0, substr($windowStart, 0, 5));

        return min($candidates)->setTimezone(new \DateTimeZone('UTC'));
    }
}
