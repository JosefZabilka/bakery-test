<?php

declare(strict_types=1);

namespace Bakery\Support;

use Bakery\Http\ApiError;

/** Sliding-window limit per bucket (e.g. "cancel:<ip>:<number>"), stored in rate_limit_hits. */
final class RateLimiter
{
    public function __construct(private readonly \PDO $pdo, private readonly Clock $clock) {}

    /** Counts this hit and throws 429 when the bucket already had $max hits in the window. */
    public function hit(string $bucket, int $max, int $windowSeconds): void
    {
        $now = $this->clock->now();
        $since = $now->modify("-{$windowSeconds} seconds")->format(Clock::DB_FORMAT);
        $count = (int) Database::run($this->pdo, 'SELECT COUNT(*) FROM rate_limit_hits WHERE bucket = ? AND created_at > ?', [$bucket, $since])->fetchColumn();
        if ($count >= $max) {
            throw new ApiError(429, 'too_many_requests', 'Příliš mnoho pokusů. Zkuste to prosím za chvíli.', [], [], ['Retry-After' => (string) $windowSeconds]);
        }
        Database::run($this->pdo, 'INSERT INTO rate_limit_hits (bucket, created_at) VALUES (?, ?)', [$bucket, $now->format(Clock::DB_FORMAT)]);
        if (random_int(1, 50) === 1) {
            Database::run($this->pdo, 'DELETE FROM rate_limit_hits WHERE created_at < ?', [$now->modify('-1 day')->format(Clock::DB_FORMAT)]);
        }
    }
}
