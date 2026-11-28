<?php

declare(strict_types=1);

namespace Bakery\Auth;

/** The signed-in staff member of a request. */
final class StaffSession
{
    /** @param list<string> $permissions */
    public function __construct(
        public readonly int $sessionId,
        public readonly int $userId,
        public readonly string $email,
        public readonly string $name,
        public readonly string $roleSlug,
        public readonly string $roleName,
        public readonly array $permissions,
        public readonly string $csrfHash,
        public readonly bool $remember,
    ) {}

    public function can(string $permission): bool
    {
        return in_array($permission, $this->permissions, true);
    }

    /** @return array<string, mixed> */
    public function toArray(): array
    {
        return [
            'id' => $this->userId,
            'email' => $this->email,
            'name' => $this->name,
            'role' => ['slug' => $this->roleSlug, 'name' => $this->roleName],
            'permissions' => $this->permissions,
        ];
    }
}
