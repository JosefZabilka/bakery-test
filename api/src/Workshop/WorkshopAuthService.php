<?php

declare(strict_types=1);

namespace Bakery\Workshop;

use Bakery\Audit\AuditLog;
use Bakery\Http\ApiError;
use Bakery\Reservations\ReservationRepository;
use Bakery\Support\Clock;
use Bakery\Support\Database;
use Bakery\Support\Tokens;

/**
 * PIN sign-in of the shared workshop device (T01–T03, T15, T16, TM01–TM04).
 *
 * The 4-digit PIN is the one the owner sets in Uživatelé (WorkshopService::setPin). Wrong
 * PINs count on the device row: from the 3rd the answer carries a warning, the 5th locks
 * the device for 5 minutes (countdown from lockedUntil). Checks run under a row lock, so
 * parallel guesses can't slip past the counter. The session is its own cookie and table:
 * it opens only /workshop/* and no admin route (and staff sessions open no workshop route).
 * A new PIN signs every device out (WorkshopService::setPin deletes the sessions).
 */
final class WorkshopAuthService
{
    public const MAX_FAILURES = 5;
    public const WARN_FROM_FAILURES = 3;
    public const LOCK_SECONDS = 300;
    /** A shared device stays signed in for 30 days of use (sliding). */
    public const SESSION_SECONDS = 30 * 24 * 3600;
    private const TOUCH_EVERY_SECONDS = 300;

    public function __construct(private readonly \PDO $pdo, private readonly Clock $clock, private readonly AuditLog $audit) {}

    /**
     * POST /workshop/auth/pin {pin}.
     *
     * @return array{token: string, expiresAt: \DateTimeImmutable, session: WorkshopSession}
     */
    public function signIn(mixed $pin, string $csrf, string $ip, string $userAgent): array
    {
        if (!is_string($pin) || preg_match('/^\d{4}$/', $pin) !== 1) {
            throw ApiError::validation(['pin' => 'PIN má 4 číslice.']);
        }
        // The outcome is decided (and the counter saved) inside the transaction; errors are thrown after the commit.
        $outcome = Database::transaction($this->pdo, function () use ($pin, $csrf, $ip, $userAgent): array {
            $device = Database::run($this->pdo, 'SELECT id, name, pin_hash, failed_attempts, locked_until FROM workshop_devices ORDER BY id LIMIT 1 FOR UPDATE')->fetch();
            $none = ['error' => null, 'until' => null, 'left' => 0, 'warning' => false, 'token' => null, 'expires' => null];
            if (!is_array($device) || $device['pin_hash'] === null) {
                return ['error' => 'not_set'] + $none;
            }
            $now = $this->clock->now();
            $lockedUntil = ReservationRepository::utc($device['locked_until'] === null ? null : (string) $device['locked_until']);
            if ($lockedUntil !== null && $lockedUntil > $now) {
                return ['error' => 'locked', 'until' => $lockedUntil] + $none;
            }
            $id = (int) $device['id'];
            if (!password_verify($pin, (string) $device['pin_hash'])) {
                $failures = ($lockedUntil !== null ? 0 : (int) $device['failed_attempts']) + 1;
                if ($failures >= self::MAX_FAILURES) {
                    $until = $now->modify('+' . self::LOCK_SECONDS . ' seconds');
                    Database::run($this->pdo, 'UPDATE workshop_devices SET failed_attempts = 0, locked_until = ? WHERE id = ?', [$until->format(Clock::DB_FORMAT), $id]);
                    $this->audit->record(null, 'workshop.locked', 'workshop_device', $id, null, ['until' => $until->format(DATE_ATOM)], $ip);

                    return ['error' => 'locked', 'until' => $until] + $none;
                }
                Database::run($this->pdo, 'UPDATE workshop_devices SET failed_attempts = ?, locked_until = NULL WHERE id = ?', [$failures, $id]);

                return ['error' => 'invalid', 'left' => self::MAX_FAILURES - $failures, 'warning' => $failures >= self::WARN_FROM_FAILURES] + $none;
            }
            Database::run($this->pdo, 'UPDATE workshop_devices SET failed_attempts = 0, locked_until = NULL WHERE id = ?', [$id]);
            $token = Tokens::random();
            $expires = $now->modify('+' . self::SESSION_SECONDS . ' seconds');
            Database::run($this->pdo, 'INSERT INTO workshop_sessions (device_id, token_hash, csrf_hash, ip, user_agent, created_at, last_seen_at, expires_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
                $id, Tokens::hash($token), Tokens::hash($csrf), mb_substr($ip, 0, 45), mb_substr($userAgent, 0, 255),
                $now->format(Clock::DB_FORMAT), $now->format(Clock::DB_FORMAT), $expires->format(Clock::DB_FORMAT),
            ]);
            $this->audit->record(null, 'workshop.sign_in', 'workshop_device', $id, null, null, $ip);

            return ['token' => $token, 'expires' => $expires] + $none;
        });

        if ($outcome['error'] === 'not_set') {
            throw new ApiError(409, 'pin_not_set', 'PIN dílny zatím není nastavený. Nastaví ho majitel v administraci (Uživatelé a role).');
        }
        $until = $outcome['until'];
        if ($outcome['error'] === 'locked' && $until !== null) {
            throw new ApiError(423, 'pin_locked', 'Příliš mnoho chybných pokusů. Zkuste to znovu za 5 minut.', [], [
                'lockedUntil' => ReservationRepository::iso($until->format(Clock::DB_FORMAT)),
                'retryAfterSeconds' => max(1, $until->getTimestamp() - $this->clock->now()->getTimestamp()),
            ]);
        }
        if ($outcome['error'] === 'invalid') {
            $left = $outcome['left'];
            throw new ApiError(401, 'pin_invalid', $outcome['warning'] ? ($left === 1 ? 'Nesprávný PIN. Zbývá 1 pokus' : "Nesprávný PIN. Zbývají {$left} pokusy") . ', pak se tablet na 5 minut zamkne.' : 'Nesprávný PIN.', [], [
                'attemptsLeft' => $left,
                'warning' => $outcome['warning'],
            ]);
        }
        $token = $outcome['token'];
        $session = $token === null ? null : $this->find($token);
        if ($token === null || $outcome['expires'] === null || $session === null) {
            throw new \LogicException('PIN sign-in ended without a session.');
        }

        return ['token' => $token, 'expiresAt' => $outcome['expires'], 'session' => $session];
    }

    public function find(string $token): ?WorkshopSession
    {
        if ($token === '') {
            return null;
        }
        $now = $this->clock->now();
        $row = Database::run($this->pdo, 'SELECT s.id, s.device_id, s.csrf_hash, s.last_seen_at, d.name
            FROM workshop_sessions s JOIN workshop_devices d ON d.id = s.device_id
            WHERE s.token_hash = ? AND s.expires_at > ?', [Tokens::hash($token), $now->format(Clock::DB_FORMAT)])->fetch();
        if (!is_array($row)) {
            return null;
        }
        $lastSeen = new \DateTimeImmutable((string) $row['last_seen_at'], new \DateTimeZone('UTC'));
        if ($now->getTimestamp() - $lastSeen->getTimestamp() >= self::TOUCH_EVERY_SECONDS) {
            Database::run($this->pdo, 'UPDATE workshop_sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?', [
                $now->format(Clock::DB_FORMAT), $now->modify('+' . self::SESSION_SECONDS . ' seconds')->format(Clock::DB_FORMAT), $row['id'],
            ]);
        }

        return new WorkshopSession((int) $row['id'], (int) $row['device_id'], (string) $row['name'], (string) $row['csrf_hash']);
    }

    public function rebindCsrf(int $sessionId, string $csrf): void
    {
        Database::run($this->pdo, 'UPDATE workshop_sessions SET csrf_hash = ? WHERE id = ?', [Tokens::hash($csrf), $sessionId]);
    }

    public function signOut(WorkshopSession $session, string $ip): void
    {
        Database::run($this->pdo, 'DELETE FROM workshop_sessions WHERE id = ?', [$session->sessionId]);
        $this->audit->record(null, 'workshop.sign_out', 'workshop_device', $session->deviceId, null, null, $ip);
    }

    /**
     * For the PIN screen before sign-in (and after a reload during a lock): is a PIN set,
     * and until when is the device locked.
     *
     * @return array{set: bool, lockedUntil: string|null, retryAfterSeconds: int|null}
     */
    public function pinState(): array
    {
        $device = Database::run($this->pdo, 'SELECT pin_hash, locked_until FROM workshop_devices ORDER BY id LIMIT 1')->fetch();
        $until = is_array($device) ? ReservationRepository::utc($device['locked_until'] === null ? null : (string) $device['locked_until']) : null;
        $now = $this->clock->now();
        if ($until !== null && $until <= $now) {
            $until = null;
        }

        return [
            'set' => is_array($device) && $device['pin_hash'] !== null,
            'lockedUntil' => $until === null ? null : ReservationRepository::iso($until->format(Clock::DB_FORMAT)),
            'retryAfterSeconds' => $until === null ? null : max(1, $until->getTimestamp() - $now->getTimestamp()),
        ];
    }
}
