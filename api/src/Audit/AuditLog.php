<?php

declare(strict_types=1);

namespace Bakery\Audit;

use Bakery\Support\Clock;

/** Who changed what and when (before/after). Call inside the transaction of the change. */
final class AuditLog
{
    public function __construct(private readonly \PDO $pdo, private readonly Clock $clock) {}

    /**
     * @param array<string, mixed>|null $before
     * @param array<string, mixed>|null $after
     */
    public function record(
        ?int $staffUserId,
        string $action,
        string $entityType,
        int|string|null $entityId,
        ?array $before = null,
        ?array $after = null,
        ?string $ip = null,
    ): void {
        $this->pdo->prepare('INSERT INTO audit_log (staff_user_id, action, entity_type, entity_id, before_json, after_json, ip, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)')->execute([
            $staffUserId,
            $action,
            $entityType,
            $entityId === null ? null : (string) $entityId,
            $before === null ? null : json_encode($before, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
            $after === null ? null : json_encode($after, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
            $ip,
            $this->clock->nowDb(),
        ]);
    }
}
