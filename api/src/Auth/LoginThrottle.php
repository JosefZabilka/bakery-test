<?php

declare(strict_types=1);

namespace Bakery\Auth;

use Bakery\Support\Clock;

/**
 * Login throttling: 5 failed attempts for one e-mail within 10 minutes lock that
 * e-mail for 10 minutes (staff, A01/U08) or 15 minutes (customers, WA-M03) from the 5th failure. Attempts made while locked are
 * not recorded, so a lock is never extended by retrying. An IP with 30 failures in
 * 10 minutes is throttled as well (spraying many e-mails).
 */
final class LoginThrottle
{
    public const MAX_FAILURES = 5;
    public const WINDOW_SECONDS = 600;
    public const LOCK_SECONDS = 600;
    public const MAX_IP_FAILURES = 30;

    public const CUSTOMER_LOCK_SECONDS = 900;

    public function __construct(
        private readonly \PDO $pdo,
        private readonly Clock $clock,
        private readonly string $scope = 'staff',
        private readonly int $lockSeconds = self::LOCK_SECONDS,
    ) {}

    public function lockSeconds(): int
    {
        return $this->lockSeconds;
    }

    public function lockedUntil(string $email): ?\DateTimeImmutable
    {
        $now = $this->clock->now();
        $since = $now->modify('-' . (self::WINDOW_SECONDS + $this->lockSeconds) . ' seconds');
        $stmt = $this->pdo->prepare('SELECT created_at, success FROM login_attempts
            WHERE scope = ? AND email = ? AND created_at > ? ORDER BY created_at, id');
        $stmt->execute([$this->scope, $email, $since->format(Clock::DB_FORMAT)]);

        $failures = [];
        foreach ($stmt->fetchAll() as $row) {
            if ((bool) $row['success']) {
                $failures = [];
                continue;
            }
            $failures[] = new \DateTimeImmutable((string) $row['created_at'], new \DateTimeZone('UTC'));
        }

        $lockedUntil = null;
        for ($i = self::MAX_FAILURES - 1, $n = count($failures); $i < $n; $i++) {
            $span = $failures[$i]->getTimestamp() - $failures[$i - self::MAX_FAILURES + 1]->getTimestamp();
            $until = $failures[$i]->modify('+' . $this->lockSeconds . ' seconds');
            if ($span <= self::WINDOW_SECONDS && $until > $now) {
                $lockedUntil = $until;
            }
        }

        return $lockedUntil;
    }

    /** Failures left before the e-mail locks (counted since the last success, in the window). */
    public function attemptsLeft(string $email): int
    {
        $stmt = $this->pdo->prepare('SELECT COUNT(*) FROM login_attempts
            WHERE scope = ? AND email = ? AND success = 0 AND created_at > ?
              AND id > COALESCE((SELECT MAX(id) FROM login_attempts
                  WHERE scope = ? AND email = ? AND success = 1), 0)');
        $since = $this->clock->now()->modify('-' . self::WINDOW_SECONDS . ' seconds')->format(Clock::DB_FORMAT);
        $stmt->execute([$this->scope, $email, $since, $this->scope, $email]);

        return max(0, self::MAX_FAILURES - (int) $stmt->fetchColumn());
    }

    public function ipThrottled(string $ip): bool
    {
        $stmt = $this->pdo->prepare('SELECT COUNT(*) FROM login_attempts WHERE scope = ? AND ip = ? AND success = 0 AND created_at > ?');
        $since = $this->clock->now()->modify('-' . self::WINDOW_SECONDS . ' seconds')->format(Clock::DB_FORMAT);
        $stmt->execute([$this->scope, $ip, $since]);

        return (int) $stmt->fetchColumn() >= self::MAX_IP_FAILURES;
    }

    public function record(string $email, string $ip, bool $success): void
    {
        $this->pdo->prepare('INSERT INTO login_attempts (scope, email, ip, success, created_at) VALUES (?, ?, ?, ?, ?)')
            ->execute([$this->scope, $email, $ip, (int) $success, $this->clock->nowDb()]);
    }
}
