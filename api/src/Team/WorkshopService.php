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
 * The shared workshop tablet (U04 → T01): the owner sets its 4-digit PIN.
 * (The old «Kdo peče» baker list is gone; the bakers table only keeps data of upgraded installs.)
 * PIN sign-in on the device: Workshop\WorkshopAuthService (phase 5).
 */
final class WorkshopService
{
    public const DEVICE_NAME = 'Dílna';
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
            // A new PIN signs every tablet/phone out.
            Database::run($this->pdo, 'DELETE FROM workshop_sessions WHERE device_id = ?', [$id]);
            // Never the PIN itself in the log.
            $this->audit->record($me->userId, 'workshop.pin_changed', 'workshop_device', (int) $id, null, null, $ip);
        });
    }
}
