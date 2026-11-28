<?php

declare(strict_types=1);

namespace Bakery\Team;

use Bakery\Audit\AuditLog;
use Bakery\Auth\StaffSession;
use Bakery\Http\ApiError;
use Bakery\Reservations\ReservationRepository;
use Bakery\Support\Clock;
use Bakery\Support\Database;

/**
 * The shared workshop tablet (U04 → T01): the owner sets its 4-digit PIN and the list of
 * bakers shown in the workshop picker = active users with role Pekař + free names.
 * PIN sign-in on the device itself comes with phase 5 (workshop app).
 */
final class WorkshopService
{
    public const DEVICE_NAME = 'Dílna';
    public const MAX_BAKER_NAMES = 30;
    /** Trivial PINs anyone would try first. */
    private const WEAK_PINS = ['0000', '1111', '2222', '3333', '4444', '5555', '6666', '7777', '8888', '9999', '1234', '4321', '0123', '9876'];

    public function __construct(private readonly \PDO $pdo, private readonly Clock $clock, private readonly AuditLog $audit) {}

    /** @return array<string, mixed> */
    public function overview(): array
    {
        $device = Database::run($this->pdo, 'SELECT d.name, d.pin_hash, d.pin_changed_at, d.locked_until, u.name AS changed_by
            FROM workshop_devices d LEFT JOIN staff_users u ON u.id = d.pin_changed_by ORDER BY d.id LIMIT 1')->fetch();
        $locked = is_array($device) && $device['locked_until'] !== null
            && new \DateTimeImmutable((string) $device['locked_until'], new \DateTimeZone('UTC')) > $this->clock->now();

        return [
            'device' => [
                'name' => is_array($device) ? $device['name'] : self::DEVICE_NAME,
                'pinSet' => is_array($device) && $device['pin_hash'] !== null,
                'pinChangedAt' => is_array($device) ? ReservationRepository::iso($device['pin_changed_at'] === null ? null : (string) $device['pin_changed_at']) : null,
                'pinChangedBy' => is_array($device) ? $device['changed_by'] : null,
                'locked' => $locked,
            ],
            'bakers' => $this->bakers(),
        ];
    }

    /** @param array<string, mixed> $body */
    public function setPin(array $body, StaffSession $me, string $ip): void
    {
        $pin = $body['pin'] ?? null;
        if (!is_string($pin) || preg_match('/^\d{4}$/', $pin) !== 1) {
            throw ApiError::validation(['pin' => 'PIN má 4 číslice.']);
        }
        if (in_array($pin, self::WEAK_PINS, true)) {
            throw ApiError::validation(['pin' => 'Tenhle PIN se snadno uhodne. Zvolte jiné 4 číslice.']);
        }
        Database::transaction($this->pdo, function () use ($pin, $me, $ip): void {
            $now = $this->clock->nowDb();
            $id = Database::run($this->pdo, 'SELECT id FROM workshop_devices ORDER BY id LIMIT 1 FOR UPDATE')->fetchColumn();
            $hash = password_hash($pin, PASSWORD_ARGON2ID);
            if ($id === false) {
                Database::run($this->pdo, 'INSERT INTO workshop_devices (name, pin_hash, failed_attempts, pin_changed_at, pin_changed_by, created_at) VALUES (?, ?, 0, ?, ?, ?)', [
                    self::DEVICE_NAME, $hash, $now, $me->userId, $now,
                ]);
                $id = (int) $this->pdo->lastInsertId();
            } else {
                // A new PIN also lifts a lock after wrong attempts.
                Database::run($this->pdo, 'UPDATE workshop_devices SET pin_hash = ?, failed_attempts = 0, locked_until = NULL, pin_changed_at = ?, pin_changed_by = ? WHERE id = ?', [
                    $hash, $now, $me->userId, $id,
                ]);
            }
            // Never the PIN itself in the log.
            $this->audit->record($me->userId, 'workshop.pin_changed', 'workshop_device', (int) $id, null, null, $ip);
        });
    }

    /**
     * Picker list: users with role Pekař (not blocked) first, then the free names.
     *
     * @return list<array{id: int|null, name: string, source: string, staffUserId: int|null}>
     */
    public function bakers(): array
    {
        $list = [];
        foreach (Database::all($this->pdo, 'SELECT u.id, u.name FROM staff_users u JOIN roles r ON r.id = u.role_id
            WHERE r.slug = \'pekar\' AND u.status = \'active\' ORDER BY u.name') as $u) {
            $list[] = ['id' => null, 'name' => (string) $u['name'], 'source' => 'user', 'staffUserId' => (int) $u['id']];
        }
        foreach (Database::all($this->pdo, 'SELECT id, name FROM bakers WHERE staff_user_id IS NULL ORDER BY sort, id') as $b) {
            $list[] = ['id' => (int) $b['id'], 'name' => (string) $b['name'], 'source' => 'name', 'staffUserId' => null];
        }

        return $list;
    }

    /**
     * PUT /admin/workshop/bakers {names: [...]}: replaces the free names (users with role
     * Pekař are always listed and are managed in Uživatelé).
     *
     * @param array<string, mixed> $body
     * @return list<array{id: int|null, name: string, source: string, staffUserId: int|null}>
     */
    public function saveBakers(array $body, StaffSession $me, string $ip): array
    {
        $names = $body['names'] ?? null;
        if (!is_array($names) || !array_is_list($names)) {
            throw ApiError::validation(['names' => 'Pošlete seznam jmen.']);
        }
        if (count($names) > self::MAX_BAKER_NAMES) {
            throw ApiError::validation(['names' => 'Nejvýše ' . self::MAX_BAKER_NAMES . ' jmen.']);
        }
        $clean = [];
        foreach ($names as $i => $name) {
            $name = is_string($name) ? trim((string) preg_replace('/\s+/u', ' ', $name)) : '';
            if ($name === '' || mb_strlen($name) > 80) {
                throw ApiError::validation(["names.{$i}" => 'Jméno má 1 až 80 znaků.']);
            }
            $key = mb_strtolower($name);
            if (isset($clean[$key])) {
                throw ApiError::validation(["names.{$i}" => 'Jméno je v seznamu dvakrát.']);
            }
            $clean[$key] = $name;
        }

        Database::transaction($this->pdo, function () use ($clean, $me, $ip): void {
            $before = array_map('strval', Database::run($this->pdo, 'SELECT name FROM bakers WHERE staff_user_id IS NULL ORDER BY sort, id')->fetchAll(\PDO::FETCH_COLUMN));
            Database::run($this->pdo, 'DELETE FROM bakers WHERE staff_user_id IS NULL');
            $sort = 0;
            foreach ($clean as $name) {
                Database::run($this->pdo, 'INSERT INTO bakers (name, staff_user_id, sort, created_at) VALUES (?, NULL, ?, ?)', [$name, $sort++, $this->clock->nowDb()]);
            }
            $this->audit->record($me->userId, 'workshop.bakers', 'workshop_device', null, ['names' => $before], ['names' => array_values($clean)], $ip);
        });

        return $this->bakers();
    }
}
