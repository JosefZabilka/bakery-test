<?php

declare(strict_types=1);

namespace Bakery\Workshop;

/** The signed-in workshop device of a request (PIN session, phase 5). */
final class WorkshopSession
{
    public function __construct(
        public readonly int $sessionId,
        public readonly int $deviceId,
        public readonly string $deviceName,
        public readonly string $csrfHash,
    ) {}

    /** @return array{id: int, name: string} */
    public function toArray(): array
    {
        return ['id' => $this->deviceId, 'name' => $this->deviceName];
    }
}
