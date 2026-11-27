<?php

declare(strict_types=1);

namespace Bakery\Support;

/** Time source; tests freeze it. Timestamps are stored in UTC, business dates in Europe/Prague. */
class Clock
{
    public const DB_FORMAT = 'Y-m-d H:i:s';

    public function now(): \DateTimeImmutable
    {
        return new \DateTimeImmutable('now', new \DateTimeZone('UTC'));
    }

    public function nowDb(): string
    {
        return $this->now()->format(self::DB_FORMAT);
    }

    public function local(): \DateTimeImmutable
    {
        return $this->now()->setTimezone(new \DateTimeZone('Europe/Prague'));
    }
}
