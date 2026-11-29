<?php

declare(strict_types=1);

namespace Bakery\Pickup;

use Bakery\Audit\AuditLog;
use Bakery\Auth\StaffSession;
use Bakery\Http\ApiError;
use Bakery\Support\Clock;
use Bakery\Support\Database;
use Bakery\Support\Settings;

/**
 * Admin Časy vyzvednutí (F01, F02): opening hours, pickup windows with capacity, order
 * cutoff, days ahead, self-cancel rules, exceptional closed days. Rule changes apply to
 * new orders only: every reservation keeps its stored cancel_until.
 */
final class PickupSettingsService
{
    private const TIME = '/^([01]\d|2[0-3]):[0-5]\d$/';

    public function __construct(
        private readonly \PDO $pdo,
        private readonly Clock $clock,
        private readonly Settings $settings,
        private readonly PickupCalendar $calendar,
        private readonly AuditLog $audit,
    ) {}

    /** @return array<string, mixed> */
    public function get(): array
    {
        $hours = Database::all($this->pdo, 'SELECT weekday, open_time, close_time FROM opening_hours ORDER BY weekday');
        $windows = Database::all($this->pdo, 'SELECT id, weekday, start_time, end_time, capacity FROM pickup_windows WHERE deleted_at IS NULL ORDER BY weekday, start_time');

        return [
            'openingHours' => array_map(static fn(array $h): array => [
                'weekday' => (int) $h['weekday'], 'open' => substr((string) $h['open_time'], 0, 5), 'close' => substr((string) $h['close_time'], 0, 5),
            ], $hours),
            'windows' => array_map(static fn(array $w): array => [
                'id' => (int) $w['id'], 'weekday' => (int) $w['weekday'], 'start' => substr((string) $w['start_time'], 0, 5),
                'end' => substr((string) $w['end_time'], 0, 5), 'capacity' => (int) $w['capacity'],
            ], $windows),
            'rules' => $this->calendar->rules()->toArray(),
        ];
    }

    /**
     * Saves the whole form (the admin's unsaved-changes bar sends everything at once).
     *
     * @param array<string, mixed> $body
     * @return array<string, mixed>
     */
    public function put(array $body, StaffSession $staff, string $ip): array
    {
        $fields = [];
        $hours = $this->parseHours($body['openingHours'] ?? null, $fields);
        $windows = $this->parseWindows($body['windows'] ?? null, $hours, $fields);
        $rules = $this->parseRules($body, $windows, $fields);
        if ($fields !== []) {
            throw ApiError::validation($fields);
        }

        return Database::transaction($this->pdo, function () use ($hours, $windows, $rules, $staff, $ip): array {
            $before = $this->get();
            $now = $this->clock->nowDb();
            Database::run($this->pdo, 'DELETE FROM opening_hours');
            foreach ($hours as $weekday => [$open, $close]) {
                Database::run($this->pdo, 'INSERT INTO opening_hours (weekday, open_time, close_time) VALUES (?, ?, ?)', [$weekday, $open, $close]);
            }
            $keep = [];
            foreach ($windows as $w) {
                if ($w['id'] !== null) {
                    $updated = Database::run($this->pdo, 'UPDATE pickup_windows SET weekday = ?, start_time = ?, end_time = ?, capacity = ? WHERE id = ? AND deleted_at IS NULL', [
                        $w['weekday'], $w['start'], $w['end'], $w['capacity'], $w['id'],
                    ])->rowCount();
                    $exists = $updated > 0 || Database::run($this->pdo, 'SELECT 1 FROM pickup_windows WHERE id = ? AND deleted_at IS NULL', [$w['id']])->fetchColumn() !== false;
                    if (!$exists) {
                        throw ApiError::validation(['windows' => 'Jeden z časů mezitím někdo smazal. Obnovte stránku.']);
                    }
                    $keep[] = $w['id'];
                } else {
                    Database::run($this->pdo, 'INSERT INTO pickup_windows (weekday, start_time, end_time, capacity) VALUES (?, ?, ?, ?)', [
                        $w['weekday'], $w['start'], $w['end'], $w['capacity'],
                    ]);
                    $keep[] = (int) $this->pdo->lastInsertId();
                }
            }
            // Removed windows are soft-deleted: existing reservations keep their window.
            Database::run($this->pdo, 'UPDATE pickup_windows SET deleted_at = ? WHERE deleted_at IS NULL AND id NOT IN (' . Database::placeholders([0, ...$keep]) . ')', [$now, 0, ...$keep]);
            foreach ($rules as $key => $value) {
                $this->settings->set($key, $value, $now);
            }
            $after = $this->get();
            $this->audit->record($staff->userId, 'settings.pickup', 'settings', 'pickup', $before, $after, $ip);

            return $after;
        });
    }

    /** @return list<array{date: string, note: string|null, reservations: int}> */
    public function closedDays(): array
    {
        $rows = Database::all($this->pdo, 'SELECT d.date, d.note, (SELECT COUNT(*) FROM reservations r WHERE r.pickup_date = d.date AND r.channel <> \'store\'
                AND r.status IN (' . Database::placeholders(PickupCalendar::ACTIVE) . ')) AS n
            FROM closed_days d WHERE d.date >= ? ORDER BY d.date', [...PickupCalendar::ACTIVE, $this->calendar->today()->format('Y-m-d')]);

        return array_map(static fn(array $r): array => ['date' => (string) $r['date'], 'note' => $r['note'] === null ? null : (string) $r['note'], 'reservations' => (int) $r['n']], $rows);
    }

    /**
     * @param array<string, mixed> $body
     * @return array{date: string, note: string|null, reservations: int}
     */
    public function addClosedDay(array $body, StaffSession $staff, string $ip): array
    {
        $date = PickupCalendar::parseDate($body['date'] ?? null);
        if ($date < $this->calendar->today()) {
            throw ApiError::validation(['date' => 'Vyberte dnešek nebo pozdější den.']);
        }
        $note = $body['note'] ?? null;
        if ($note !== null && (!is_string($note) || mb_strlen($note) > 200)) {
            throw ApiError::validation(['note' => 'Poznámka může mít nejvýš 200 znaků.']);
        }
        $note = is_string($note) && trim($note) !== '' ? trim($note) : null;
        Database::transaction($this->pdo, function () use ($date, $note, $staff, $ip): void {
            Database::run($this->pdo, 'INSERT INTO closed_days (date, note) VALUES (?, ?) AS new ON DUPLICATE KEY UPDATE note = new.note', [$date->format('Y-m-d'), $note]);
            $this->audit->record($staff->userId, 'closed_day.add', 'closed_day', $date->format('Y-m-d'), null, ['note' => $note], $ip);
        });
        foreach ($this->closedDays() as $day) {
            if ($day['date'] === $date->format('Y-m-d')) {
                return $day; // reservations > 0: the admin warns that those orders stay and need a call
            }
        }

        return ['date' => $date->format('Y-m-d'), 'note' => $note, 'reservations' => 0];
    }

    public function removeClosedDay(\DateTimeImmutable $date, StaffSession $staff, string $ip): void
    {
        Database::transaction($this->pdo, function () use ($date, $staff, $ip): void {
            $deleted = Database::run($this->pdo, 'DELETE FROM closed_days WHERE date = ?', [$date->format('Y-m-d')])->rowCount();
            if ($deleted === 0) {
                throw new ApiError(404, 'not_found', 'Zavřený den nenalezen.');
            }
            $this->audit->record($staff->userId, 'closed_day.remove', 'closed_day', $date->format('Y-m-d'), null, null, $ip);
        });
    }

    /**
     * @param array<string, string> $fields
     * @return array<int, array{0: string, 1: string}>
     */
    private function parseHours(mixed $value, array &$fields): array
    {
        $hours = [];
        if (!is_array($value) || !array_is_list($value)) {
            $fields['openingHours'] = 'Neplatná otevírací doba.';

            return [];
        }
        foreach ($value as $i => $h) {
            $weekday = is_array($h) ? ($h['weekday'] ?? null) : null;
            $open = is_array($h) ? ($h['open'] ?? null) : null;
            $close = is_array($h) ? ($h['close'] ?? null) : null;
            if (!is_int($weekday) || $weekday < 1 || $weekday > 7 || isset($hours[$weekday])) {
                $fields["openingHours.{$i}.weekday"] = 'Každý den může být uvedený jen jednou.';
            } elseif (!is_string($open) || !preg_match(self::TIME, $open) || !is_string($close) || !preg_match(self::TIME, $close) || $open >= $close) {
                $fields["openingHours.{$i}"] = 'Otevírací doba musí začínat dřív, než končí (HH:MM).';
            } else {
                $hours[$weekday] = [$open, $close];
            }
        }
        ksort($hours);

        return $hours;
    }

    /**
     * @param array<int, array{0: string, 1: string}> $hours
     * @param array<string, string> $fields
     * @return list<array{id: int|null, weekday: int, start: string, end: string, capacity: int}>
     */
    private function parseWindows(mixed $value, array $hours, array &$fields): array
    {
        if (!is_array($value) || !array_is_list($value)) {
            $fields['windows'] = 'Neplatné časy vyzvednutí.';

            return [];
        }
        $out = [];
        foreach ($value as $i => $w) {
            $w = is_array($w) ? $w : [];
            $id = $w['id'] ?? null;
            $weekday = $w['weekday'] ?? null;
            $start = $w['start'] ?? null;
            $end = $w['end'] ?? null;
            $capacity = $w['capacity'] ?? null;
            if (($id !== null && (!is_int($id) || $id <= 0)) || !is_int($weekday) || !is_string($start) || !is_string($end)
                || !preg_match(self::TIME, $start) || !preg_match(self::TIME, $end) || $start >= $end) {
                $fields["windows.{$i}"] = 'Čas vyzvednutí musí začínat dřív, než končí (HH:MM).';
                continue;
            }
            if (!isset($hours[$weekday])) {
                $fields["windows.{$i}"] = 'V tento den máte zavřeno.';
                continue;
            }
            if ($start < $hours[$weekday][0] || $end > $hours[$weekday][1]) {
                $fields["windows.{$i}"] = "Čas musí být v otevírací době {$hours[$weekday][0]}–{$hours[$weekday][1]}.";
                continue;
            }
            if (!is_int($capacity) || $capacity < 1 || $capacity > 500) {
                $fields["windows.{$i}.capacity"] = 'Kapacita musí být 1 až 500 rezervací.';
                continue;
            }
            foreach ($out as $other) {
                if ($other['weekday'] === $weekday && $start < $other['end'] && $other['start'] < $end) {
                    $fields["windows.{$i}"] = "Překrývá se s časem {$other['start']}–{$other['end']}.";
                    continue 2;
                }
            }
            $out[] = ['id' => $id, 'weekday' => $weekday, 'start' => $start, 'end' => $end, 'capacity' => $capacity];
        }
        foreach (array_keys($hours) as $weekday) {
            if (array_filter($out, static fn(array $w): bool => $w['weekday'] === $weekday) === []) {
                $fields["windows.day{$weekday}"] = 'Každý otevřený den potřebuje aspoň jeden čas vyzvednutí.';
            }
        }

        return $out;
    }

    /**
     * @param array<string, mixed> $body
     * @param list<array{id: int|null, weekday: int, start: string, end: string, capacity: int}> $windows
     * @param array<string, string> $fields
     * @return array<string, string> settings key → value
     */
    private function parseRules(array $body, array $windows, array &$fields): array
    {
        $out = [];
        $cutoff = $body['cutoffTime'] ?? null;
        if (!is_string($cutoff) || !preg_match(self::TIME, $cutoff)) {
            $fields['cutoffTime'] = 'Zadejte čas ve tvaru HH:MM.';
        } else {
            $out['order_cutoff'] = $cutoff;
        }
        $daysAhead = $body['daysAhead'] ?? null;
        if (!is_int($daysAhead) || $daysAhead < 1 || $daysAhead > 30) {
            $fields['daysAhead'] = 'Objednávat dopředu jde 1 až 30 dní.';
        } else {
            $out['days_ahead'] = (string) $daysAhead;
        }
        $enabled = $body['selfCancelEnabled'] ?? null;
        if (!is_bool($enabled)) {
            $fields['selfCancelEnabled'] = 'Neplatná hodnota.';
        } else {
            $out['self_cancel_enabled'] = $enabled ? '1' : '0';
        }
        $earliest = $windows === [] ? '23:59' : min(array_column($windows, 'start'));
        foreach (['selfCancel' => 'self_cancel', 'largeSelfCancel' => 'large_self_cancel'] as $key => $prefix) {
            $rule = is_array($body[$key] ?? null) ? $body[$key] : [];
            $days = $rule['daysBefore'] ?? null;
            $time = $rule['time'] ?? null;
            if (!is_int($days) || $days < 0 || $days > 14) {
                $fields["{$key}.daysBefore"] = 'Zadejte 0 až 14 dní předem.';
            } elseif (!is_string($time) || !preg_match(self::TIME, $time)) {
                $fields["{$key}.time"] = 'Zadejte čas ve tvaru HH:MM.';
            } elseif ($days === 0 && $time > $earliest) {
                $fields["{$key}.time"] = "Lhůta nesmí být až po začátku vyzvednutí ({$earliest}).";
            } else {
                $out["{$prefix}_days_before"] = (string) $days;
                $out["{$prefix}_time"] = $time;
            }
        }

        return $out;
    }
}
