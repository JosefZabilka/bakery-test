<?php

declare(strict_types=1);

namespace Bakery\Production;

/** Who changed production progress: the workshop device (PIN session) or a staff member in the admin. */
final class ProgressActor
{
    private function __construct(
        public readonly ?int $deviceId,
        public readonly ?int $staffUserId,
        public readonly string $ip,
    ) {}

    public static function device(int $deviceId, string $ip): self
    {
        return new self($deviceId, null, $ip);
    }

    public static function staff(int $staffUserId, string $ip): self
    {
        return new self(null, $staffUserId, $ip);
    }
}
