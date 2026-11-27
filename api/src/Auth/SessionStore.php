<?php

declare(strict_types=1);

namespace Bakery\Auth;

use Bakery\Support\Clock;
use Bakery\Support\Tokens;

/**
 * Server-side staff sessions. The cookie holds a random token; the DB keeps only its hash.
 * "Zůstat přihlášen 30 dní" = fixed 30 days; otherwise 12 hours sliding with activity.
 */
final class SessionStore
{
    public const REMEMBER_SECONDS = 30 * 24 * 3600;
    public const IDLE_SECONDS = 12 * 3600;
    private const TOUCH_EVERY_SECONDS = 300;

    public function __construct(private readonly \PDO $pdo, private readonly Clock $clock) {}

    /** @return array{token: string, expiresAt: \DateTimeImmutable} */
    public function create(int $userId, bool $remember, string $csrf, string $ip, string $userAgent): array
    {
        $token = Tokens::random();
        $now = $this->clock->now();
        $expires = $now->modify('+' . ($remember ? self::REMEMBER_SECONDS : self::IDLE_SECONDS) . ' seconds');
        $this->pdo->prepare('INSERT INTO staff_sessions (staff_user_id, token_hash, csrf_hash, remember, ip, user_agent, created_at, last_seen_at, expires_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')->execute([
            $userId, Tokens::hash($token), Tokens::hash($csrf), (int) $remember, $ip,
            mb_substr($userAgent, 0, 255), $now->format(Clock::DB_FORMAT), $now->format(Clock::DB_FORMAT),
            $expires->format(Clock::DB_FORMAT),
        ]);

        return ['token' => $token, 'expiresAt' => $expires];
    }

    public function find(string $token): ?StaffSession
    {
        if ($token === '') {
            return null;
        }
        $stmt = $this->pdo->prepare('SELECT s.id, s.staff_user_id, s.csrf_hash, s.remember, s.last_seen_at,
                u.email, u.name, r.id AS role_id, r.slug AS role_slug, r.name AS role_name
            FROM staff_sessions s
            JOIN staff_users u ON u.id = s.staff_user_id AND u.status = \'active\'
            JOIN roles r ON r.id = u.role_id
            WHERE s.token_hash = ? AND s.expires_at > ?');
        $now = $this->clock->now();
        $stmt->execute([Tokens::hash($token), $now->format(Clock::DB_FORMAT)]);
        $row = $stmt->fetch();
        if ($row === false) {
            return null;
        }
        $perms = $this->pdo->prepare('SELECT permission FROM role_permissions WHERE role_id = ? ORDER BY permission');
        $perms->execute([$row['role_id']]);

        $session = new StaffSession(
            (int) $row['id'],
            (int) $row['staff_user_id'],
            (string) $row['email'],
            (string) $row['name'],
            (string) $row['role_slug'],
            (string) $row['role_name'],
            array_values(array_map('strval', $perms->fetchAll(\PDO::FETCH_COLUMN))),
            (string) $row['csrf_hash'],
            (bool) $row['remember'],
        );

        $lastSeen = new \DateTimeImmutable((string) $row['last_seen_at'], new \DateTimeZone('UTC'));
        if ($now->getTimestamp() - $lastSeen->getTimestamp() >= self::TOUCH_EVERY_SECONDS) {
            $sql = $session->remember
                ? 'UPDATE staff_sessions SET last_seen_at = ? WHERE id = ?'
                : 'UPDATE staff_sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?';
            $params = $session->remember
                ? [$now->format(Clock::DB_FORMAT), $session->sessionId]
                : [$now->format(Clock::DB_FORMAT), $now->modify('+' . self::IDLE_SECONDS . ' seconds')->format(Clock::DB_FORMAT), $session->sessionId];
            $this->pdo->prepare($sql)->execute($params);
        }

        return $session;
    }

    public function rebindCsrf(int $sessionId, string $csrf): void
    {
        $this->pdo->prepare('UPDATE staff_sessions SET csrf_hash = ? WHERE id = ?')->execute([Tokens::hash($csrf), $sessionId]);
    }

    public function revoke(int $sessionId): void
    {
        $this->pdo->prepare('DELETE FROM staff_sessions WHERE id = ?')->execute([$sessionId]);
    }

    public function revokeAllFor(int $userId): void
    {
        $this->pdo->prepare('DELETE FROM staff_sessions WHERE staff_user_id = ?')->execute([$userId]);
    }

    public function purgeExpired(): int
    {
        $stmt = $this->pdo->prepare('DELETE FROM staff_sessions WHERE expires_at <= ?');
        $stmt->execute([$this->clock->nowDb()]);

        return $stmt->rowCount();
    }
}
