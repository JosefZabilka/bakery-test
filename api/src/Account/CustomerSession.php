<?php

declare(strict_types=1);

namespace Bakery\Account;

/** A signed-in customer (request attribute 'customer'). */
final class CustomerSession
{
    public function __construct(
        public readonly int $sessionId,
        public readonly int $accountId,
        public readonly int $customerId,
        public readonly string $email,
    ) {}
}
