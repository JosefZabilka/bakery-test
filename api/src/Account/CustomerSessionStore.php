<?php

declare(strict_types=1);

namespace Bakery\Account;

use Bakery\Support\Clock;
use Bakery\Support\Database;
use Bakery\Support\Tokens;

/**
 * Server-side customer sessions: 30 days per device from the login. The cookie holds a
 * random token, the DB only its hash. A blocked or closed account has no valid session
 * (checked on every request, so blocking signs the customer out at once).
 */
final class CustomerSessionStore
{
    public const LIFETIME_SECONDS = 30 * 24 * 3600;
    private const TOUCH_EVERY_SECONDS = 300;

    public function __construct(private readonly \PDO $pdo, private readonly Clock $clock) {}

    /** @return array{token: string, expiresAt: \DateTimeImmutable} */
    public function create(int $accountId, string $ip, string $userAgent): array
    {
        $token = Tokens::random();
        $now = $this->clock->now();
        $expires = $now->modify('+' . self::LIFETIME_SECONDS . ' seconds');
        Database::run($this->pdo, 'INSERT INTO customer_sessions (account_id, token_hash, ip, user_agent, created_at, last_seen_at, expires_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)', [
            $accountId, Tokens::hash($token), $ip, mb_substr($userAgent, 0, 255),
            $now->format(Clock::DB_FORMAT), $now->format(Clock::DB_FORMAT), $expires->format(Clock::DB_FORMAT),
        ]);

        return ['token' => $token, 'expiresAt' => $expires];
    }

    public function find(string $token): ?CustomerSession
    {
        if ($token === '' || strlen($token) > 100) {
            return null;
        }
        $now = $this->clock->now();
        $row = Database::run($this->pdo, 'SELECT s.id, s.account_id, s.last_seen_at, a.customer_id, a.email
            FROM customer_sessions s
            JOIN customer_accounts a ON a.id = s.account_id AND a.blocked_at IS NULL AND a.closed_at IS NULL
            WHERE s.token_hash = ? AND s.expires_at > ?', [Tokens::hash($token), $now->format(Clock::DB_FORMAT)])->fetch();
        if (!is_array($row)) {
            return null;
        }
        $lastSeen = new \DateTimeImmutable((string) $row['last_seen_at'], new \DateTimeZone('UTC'));
        if ($now->getTimestamp() - $lastSeen->getTimestamp() >= self::TOUCH_EVERY_SECONDS) {
            Database::run($this->pdo, 'UPDATE customer_sessions SET last_seen_at = ? WHERE id = ?', [$now->format(Clock::DB_FORMAT), $row['id']]);
        }

        return new CustomerSession((int) $row['id'], (int) $row['account_id'], (int) $row['customer_id'], (string) $row['email']);
    }

    public function revoke(int $sessionId): void
    {
        Database::run($this->pdo, 'DELETE FROM customer_sessions WHERE id = ?', [$sessionId]);
    }

    public function revokeAllFor(int $accountId): void
    {
        Database::run($this->pdo, 'DELETE FROM customer_sessions WHERE account_id = ?', [$accountId]);
    }
}
