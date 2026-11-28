<?php

declare(strict_types=1);

namespace Bakery\Delivery;

use Bakery\Audit\AuditLog;
use Bakery\Auth\StaffSession;
use Bakery\Http\ApiError;
use Bakery\Pickup\PickupCalendar;
use Bakery\Settings\SettingsService;
use Bakery\Support\Clock;
use Bakery\Support\Database;
use Bakery\Support\Settings;

/**
 * Admin «Doručení» (D11–D19): rules, pause, delivery slots and the area list. PUT takes any
 * subset of the fields (the pause toast's «Vrátit» sends just the pause back); every rule is
 * validated against the merged values, so «zdarma od» must stay above the minimum.
 */
final class DeliverySettingsService
{
    private const TIME = '/^([01]\d|2[0-3]):[0-5]\d$/';
    private const MAX_ZONES = 500;

    public function __construct(
        private readonly \PDO $pdo,
        private readonly Clock $clock,
        private readonly Settings $settings,
        private readonly PickupCalendar $calendar,
        private readonly DeliveryRepository $repo,
        private readonly AuditLog $audit,
    ) {}

    public function rules(): DeliveryRules
    {
        return DeliveryRules::fromSettings($this->settings);
    }

    /** @return array<string, mixed> */
    public function get(): array
    {
        $rules = $this->rules();
        $today = $this->calendar->today();
        $keys = array_keys(DeliveryRules::DEFAULTS);
        $saved = Database::run($this->pdo, 'SELECT MAX(updated_at) FROM settings WHERE `key` IN (' . Database::placeholders($keys) . ')', $keys)->fetchColumn();

        return [
            'settings' => $rules->toArray(),
            'pausedActive' => $rules->pausedOn($today),
            'resumesOn' => $rules->resumesOn($today, $this->repo->deliversOn($this->calendar)),
            'slots' => $this->repo->allSlots(),
            'zones' => $this->repo->zones(),
            // D13: «2 žádosti o doručení čekají na odpověď» + «Otevřít žádosti».
            'pendingRequests' => $this->repo->pendingCount(),
            // D11 «Tento týden».
            'week' => $this->repo->weekStats($today),
            'options' => [
                'areaKm' => DeliveryRules::AREA_OPTIONS,
                'minOrderCzk' => ['min' => 0, 'max' => DeliveryRules::MIN_ORDER_MAX],
                'feeCzk' => ['min' => 0, 'max' => DeliveryRules::FEE_MAX],
                'windowMinutes' => ['min' => DeliveryRules::WINDOW_MIN, 'max' => DeliveryRules::WINDOW_MAX],
                'replyWithinHours' => ['min' => 1, 'max' => DeliveryRules::REPLY_MAX_HOURS],
                'pausedMessageMax' => DeliveryRules::MESSAGE_MAX,
            ],
            'savedAt' => is_string($saved) ? (new \DateTimeImmutable($saved, new \DateTimeZone('UTC')))->setTimezone(PickupCalendar::tz())->format(DATE_ATOM) : null,
        ];
    }

    /**
     * @param array<string, mixed> $body
     * @return array<string, mixed>
     */
    public function put(array $body, StaffSession $staff, string $ip): array
    {
        if ($body === []) {
            throw ApiError::validation(['settings' => 'Pošlete aspoň jedno nastavení.']);
        }
        $fields = [];
        $changes = $this->parseRules($body, $fields);
        $slots = array_key_exists('slots', $body) ? $this->parseSlots($body['slots'], $fields) : null;
        $zones = array_key_exists('zones', $body) ? $this->parseZones($body['zones'], $fields) : null;
        $this->checkMerged($body, $changes, $fields);
        if ($fields !== []) {
            throw ApiError::validation($fields);
        }

        return Database::transaction($this->pdo, function () use ($changes, $slots, $zones, $staff, $ip): array {
            $before = $this->snapshot();
            $now = $this->clock->nowDb();
            foreach ($changes as $key => $value) {
                $this->settings->set($key, $value, $now);
            }
            if ($slots !== null) {
                $this->saveSlots($slots, $now);
            }
            if ($zones !== null) {
                $this->saveZones($zones, $now);
            }
            $after = $this->snapshot();
            if ($after !== $before) {
                $this->settings->set(SettingsService::VERSION_KEY, (string) ($this->settings->int(SettingsService::VERSION_KEY, 0) + 1), $now);
                $this->audit->record($staff->userId, 'settings.delivery', 'settings', 'delivery', $before, $after, $ip);
            }

            return $this->get();
        });
    }

    /** @return array<string, mixed> */
    private function snapshot(): array
    {
        return ['settings' => $this->rules()->toArray(), 'slots' => $this->repo->allSlots(), 'zones' => $this->repo->zones()];
    }

    /**
     * @param array<string, mixed> $body
     * @param array<string, string> $fields
     * @return array<string, string> settings key → value
     */
    private function parseRules(array $body, array &$fields): array
    {
        $out = [];
        $int = static function (string $field, string $key, int $min, int $max, string $message) use ($body, &$fields, &$out): void {
            if (!array_key_exists($field, $body)) {
                return;
            }
            $v = $body[$field];
            if (!is_int($v) || $v < $min || $v > $max) {
                $fields[$field] = $message;

                return;
            }
            $out[$key] = (string) $v;
        };
        $bool = static function (string $field, string $key) use ($body, &$fields, &$out): void {
            if (!array_key_exists($field, $body)) {
                return;
            }
            if (!is_bool($body[$field])) {
                $fields[$field] = 'Pošlete true nebo false.';

                return;
            }
            $out[$key] = $body[$field] ? '1' : '0';
        };

        $bool('enabled', 'delivery_enabled');
        $int('minOrderCzk', 'delivery_min_order_czk', 0, DeliveryRules::MIN_ORDER_MAX, 'Doručení od může být 0 až 20 000 Kč.');
        $int('feeCzk', 'delivery_fee_czk', 0, DeliveryRules::FEE_MAX, 'Doprava může stát 0 až 2 000 Kč.');
        if (array_key_exists('freeFromCzk', $body)) {
            $v = $body['freeFromCzk'];
            if ($v === null || $v === '') {
                $out['delivery_free_from_czk'] = '';
            } elseif (!is_int($v) || $v < 1 || $v > 100000) {
                $fields['freeFromCzk'] = 'Zadejte částku v Kč, nebo nechte prázdné (doprava se platí vždy).';
            } else {
                $out['delivery_free_from_czk'] = (string) $v;
            }
        }
        if (array_key_exists('areaKm', $body)) {
            if (!in_array($body['areaKm'], DeliveryRules::AREA_OPTIONS, true)) {
                $fields['areaKm'] = 'Vyberte vzdálenost ze seznamu.';
            } else {
                $out['delivery_area_km'] = (string) $body['areaKm'];
            }
        }
        foreach (['orderDeadline' => 'delivery_order', 'cancelDeadline' => 'delivery_cancel'] as $field => $prefix) {
            if (!array_key_exists($field, $body)) {
                continue;
            }
            $rule = is_array($body[$field]) ? $body[$field] : [];
            $days = $rule['daysBefore'] ?? null;
            $time = $rule['time'] ?? null;
            if (!is_int($days) || $days < 0 || $days > 14) {
                $fields["{$field}.daysBefore"] = 'Zadejte 0 až 14 dní předem.';
            } elseif (!is_string($time) || !preg_match(self::TIME, $time)) {
                $fields["{$field}.time"] = 'Zadejte čas ve tvaru HH:MM.';
            } else {
                $out["{$prefix}_days_before"] = (string) $days;
                $out["{$prefix}_time"] = $time;
            }
        }
        $int('windowMinutes', 'delivery_window_minutes', DeliveryRules::WINDOW_MIN, DeliveryRules::WINDOW_MAX, 'Dovezeme do 15 až 240 minut od začátku času.');
        $int('replyWithinHours', 'delivery_reply_hours', 1, DeliveryRules::REPLY_MAX_HOURS, 'Odpovíte do 1 až 24 hodin.');
        $bool('paused', 'delivery_paused');
        if (array_key_exists('pausedUntil', $body)) {
            $v = $body['pausedUntil'];
            if ($v === null || $v === '') {
                $out['delivery_paused_until'] = ''; // «Do odvolání»
            } else {
                try {
                    $out['delivery_paused_until'] = PickupCalendar::parseDate($v, 'pausedUntil')->format('Y-m-d');
                } catch (ApiError $e) {
                    $fields += $e->fields;
                }
            }
        }
        if (array_key_exists('pausedMessage', $body)) {
            $v = $body['pausedMessage'];
            $text = is_string($v) ? trim(preg_replace('/\s+/u', ' ', $v) ?? '') : ($v === null ? '' : null);
            if ($text === null || mb_strlen($text) > DeliveryRules::MESSAGE_MAX) {
                $fields['pausedMessage'] = 'Zpráva pro zákazníky může mít nejvýš 160 znaků.';
            } else {
                $out['delivery_paused_message'] = $text;
            }
        }

        return $out;
    }

    /**
     * Rules across fields, on the values as they will be after the save.
     *
     * @param array<string, mixed> $body
     * @param array<string, string> $changes
     * @param array<string, string> $fields
     */
    private function checkMerged(array $body, array $changes, array &$fields): void
    {
        $merged = fn(string $key): string => $changes[$key] ?? $this->settings->get($key, DeliveryRules::DEFAULTS[$key]);
        $min = (int) $merged('delivery_min_order_czk');
        $free = $merged('delivery_free_from_czk');
        if ($free !== '' && (int) $free <= $min && !isset($fields['freeFromCzk']) && !isset($fields['minOrderCzk'])) {
            $fields['freeFromCzk'] = 'Doprava zdarma musí začínat nad částkou Doručení od (' . $min . ' Kč).';
        }
        // D17: a pause «Do kdy» in the past. Only checked when the pause or its date is being saved.
        $until = $merged('delivery_paused_until');
        if ($merged('delivery_paused') === '1' && $until !== '' && (array_key_exists('pausedUntil', $body) || ($changes['delivery_paused'] ?? null) === '1')
            && $until < $this->calendar->today()->format('Y-m-d') && !isset($fields['pausedUntil'])) {
            $fields['pausedUntil'] = 'Toto datum už proběhlo. Vyberte dnešek nebo pozdější den, nebo «Do odvolání».';
        }
    }

    /**
     * @param array<string, string> $fields
     * @return list<array{id: int|null, weekday: int, start: string, end: string, capacity: int}>
     */
    private function parseSlots(mixed $value, array &$fields): array
    {
        if (!is_array($value) || !array_is_list($value)) {
            $fields['slots'] = 'Neplatné časy doručení.';

            return [];
        }
        $out = [];
        foreach ($value as $i => $s) {
            $s = is_array($s) ? $s : [];
            $id = $s['id'] ?? null;
            $weekday = $s['weekday'] ?? null;
            $start = $s['start'] ?? null;
            $end = $s['end'] ?? null;
            $capacity = $s['capacity'] ?? null;
            if (($id !== null && (!is_int($id) || $id <= 0)) || !is_int($weekday) || $weekday < 1 || $weekday > 7
                || !is_string($start) || !is_string($end) || !preg_match(self::TIME, $start) || !preg_match(self::TIME, $end) || $start >= $end) {
                $fields["slots.{$i}"] = 'Čas doručení musí začínat dřív, než končí (HH:MM).';
                continue;
            }
            if (!is_int($capacity) || $capacity < 1 || $capacity > 50) {
                $fields["slots.{$i}.capacity"] = 'Kapacita musí být 1 až 50 doručení.';
                continue;
            }
            foreach ($out as $other) {
                if ($other['weekday'] === $weekday && $start < $other['end'] && $other['start'] < $end) {
                    $fields["slots.{$i}"] = "Překrývá se s časem {$other['start']}–{$other['end']}.";
                    continue 2;
                }
            }
            $out[] = ['id' => $id, 'weekday' => $weekday, 'start' => $start, 'end' => $end, 'capacity' => $capacity];
        }

        return $out;
    }

    /**
     * @param array<string, string> $fields
     * @return list<array{id: int|null, postcode: string, street: string|null, city: string, distanceKm: float}>
     */
    private function parseZones(mixed $value, array &$fields): array
    {
        if (!is_array($value) || !array_is_list($value) || count($value) > self::MAX_ZONES) {
            $fields['zones'] = 'Seznam míst je neplatný (nejvýš 500 řádků).';

            return [];
        }
        $out = [];
        $seen = [];
        foreach ($value as $i => $z) {
            $z = is_array($z) ? $z : [];
            $id = $z['id'] ?? null;
            $postcode = is_string($z['postcode'] ?? null) ? (preg_replace('/\s/', '', $z['postcode']) ?? '') : '';
            $street = is_string($z['street'] ?? null) ? DeliveryRepository::streetName(preg_replace('/\s+/u', ' ', $z['street']) ?? '') : '';
            $city = is_string($z['city'] ?? null) ? trim(preg_replace('/\s+/u', ' ', $z['city']) ?? '') : '';
            $km = $z['distanceKm'] ?? null;
            if ($id !== null && (!is_int($id) || $id <= 0)) {
                $fields["zones.{$i}"] = 'Neplatný řádek.';
            } elseif (preg_match('/^\d{5}$/', $postcode) !== 1) {
                $fields["zones.{$i}.postcode"] = 'Zadejte PSČ ve tvaru 110 00.';
            } elseif (mb_strlen($street) > 160) {
                $fields["zones.{$i}.street"] = 'Ulice je příliš dlouhá.';
            } elseif (mb_strlen($city) < 2 || mb_strlen($city) > 80) {
                $fields["zones.{$i}.city"] = 'Vyplňte obec nebo část obce.';
            } elseif ((!is_int($km) && !is_float($km)) || $km < 0 || $km > 100) {
                $fields["zones.{$i}.distanceKm"] = 'Vzdálenost od prodejny je 0 až 100 km.';
            } else {
                $key = $postcode . '|' . mb_strtolower($street);
                if (isset($seen[$key])) {
                    $fields["zones.{$i}"] = 'Toto místo už v seznamu je.';
                    continue;
                }
                $seen[$key] = true;
                $out[] = ['id' => $id, 'postcode' => $postcode, 'street' => $street === '' ? null : $street, 'city' => $city, 'distanceKm' => round((float) $km, 1)];
            }
        }

        return $out;
    }

    /** @param list<array{id: int|null, weekday: int, start: string, end: string, capacity: int}> $slots */
    private function saveSlots(array $slots, string $now): void
    {
        $keep = [];
        foreach ($slots as $s) {
            if ($s['id'] !== null) {
                $exists = Database::run($this->pdo, 'SELECT 1 FROM delivery_slots WHERE id = ? AND deleted_at IS NULL', [$s['id']])->fetchColumn() !== false;
                if (!$exists) {
                    throw ApiError::validation(['slots' => 'Jeden z časů mezitím někdo smazal. Obnovte stránku.']);
                }
                Database::run($this->pdo, 'UPDATE delivery_slots SET weekday = ?, start_time = ?, end_time = ?, capacity = ? WHERE id = ?', [
                    $s['weekday'], $s['start'], $s['end'], $s['capacity'], $s['id'],
                ]);
                $keep[] = $s['id'];
            } else {
                Database::run($this->pdo, 'INSERT INTO delivery_slots (weekday, start_time, end_time, capacity) VALUES (?, ?, ?, ?)', [
                    $s['weekday'], $s['start'], $s['end'], $s['capacity'],
                ]);
                $keep[] = (int) $this->pdo->lastInsertId();
            }
        }
        // Removed slots are soft-deleted: requests keep pointing at the slot they were made for.
        Database::run($this->pdo, 'UPDATE delivery_slots SET deleted_at = ? WHERE deleted_at IS NULL AND id NOT IN (' . Database::placeholders([0, ...$keep]) . ')', [$now, 0, ...$keep]);
    }

    /** @param list<array{id: int|null, postcode: string, street: string|null, city: string, distanceKm: float}> $zones */
    private function saveZones(array $zones, string $now): void
    {
        $keep = [];
        foreach ($zones as $z) {
            $updated = $z['id'] !== null && Database::run($this->pdo, 'SELECT 1 FROM delivery_zones WHERE id = ?', [$z['id']])->fetchColumn() !== false;
            if ($updated) {
                Database::run($this->pdo, 'UPDATE delivery_zones SET postcode = ?, street = ?, city = ?, distance_km = ? WHERE id = ?', [
                    $z['postcode'], $z['street'], $z['city'], $z['distanceKm'], $z['id'],
                ]);
                $keep[] = (int) $z['id'];
            } else {
                Database::run($this->pdo, 'INSERT INTO delivery_zones (postcode, street, city, distance_km, created_at) VALUES (?, ?, ?, ?, ?)', [
                    $z['postcode'], $z['street'], $z['city'], $z['distanceKm'], $now,
                ]);
                $keep[] = (int) $this->pdo->lastInsertId();
            }
        }
        Database::run($this->pdo, 'DELETE FROM delivery_zones WHERE id NOT IN (' . Database::placeholders([0, ...$keep]) . ')', [0, ...$keep]);
    }
}
