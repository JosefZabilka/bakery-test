<?php

declare(strict_types=1);

namespace Bakery\Tests\Support;

use Bakery\Support\Clock;

/** Clock for tests: stays put until advanced. */
final class FrozenClock extends Clock
{
    private \DateTimeImmutable $now;

    public function __construct(string $utc = '2026-11-27 10:00:00')
    {
        $this->now = new \DateTimeImmutable($utc, new \DateTimeZone('UTC'));
    }

    public function now(): \DateTimeImmutable
    {
        return $this->now;
    }

    public function advance(string $modifier): void
    {
        $this->now = $this->now->modify($modifier);
    }
}
