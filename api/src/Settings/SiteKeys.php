<?php

declare(strict_types=1);

namespace Bakery\Settings;

use Bakery\Audit\AuditLog;
use Bakery\Auth\StaffSession;
use Bakery\Http\ApiError;
use Bakery\Support\Clock;
use Bakery\Support\Database;
use Bakery\Support\Tokens;

/**
 * Publishable keys for websites on other domains (X-Site-Key: pk_live_…). Not a secret (it sits
 * in the site's page source): it names the site and lets a cross-site call skip the CSRF cookie,
 * which a browser doesn't send cross-site anyway. Only its sha256 is stored; the full key is
 * shown once, at creation. Revoking is final.
 */
final class SiteKeys
{
    public const MAX_ACTIVE = 10;

    public function __construct(
        private readonly \PDO $pdo,
        private readonly Clock $clock,
        private readonly AuditLog $audit,
    ) {}

    /** @return list<array<string, mixed>> active keys first, newest first */
    public function list(): array
    {
        $rows = Database::all($this->pdo, 'SELECT k.*, u.name AS created_by_name FROM site_keys k LEFT JOIN staff_users u ON u.id = k.created_by
            ORDER BY k.revoked_at IS NOT NULL, k.created_at DESC, k.id DESC');

        return array_map(self::view(...), $rows);
    }

    /**
     * @param array<string, mixed> $body {name, kind: live|test}
     *
     * @return array{key: array<string, mixed>, secret: string}
     */
    public function create(array $body, StaffSession $me, string $ip): array
    {
        $fields = [];
        $name = is_string($body['name'] ?? null) ? trim($body['name']) : '';
        if ($name === '' || mb_strlen($name) > 80 || preg_match('/[\x00-\x1F\x7F]/', $name) === 1) {
            $fields['name'] = 'Pojmenujte klíč (nejvýše 80 znaků), např. „Web pekárny“.';
        }
        $kind = $body['kind'] ?? 'live';
        if (!in_array($kind, ['live', 'test'], true)) {
            $fields['kind'] = 'Vyberte Ostrý nebo Testovací.';
        }
        if ($fields !== []) {
            throw ApiError::validation($fields);
        }

        return Database::transaction($this->pdo, function () use ($name, $kind, $me, $ip): array {
            $active = (int) Database::run($this->pdo, 'SELECT COUNT(*) FROM site_keys WHERE revoked_at IS NULL FOR UPDATE')->fetchColumn();
            if ($active >= self::MAX_ACTIVE) {
                throw new ApiError(409, 'too_many_keys', 'Aktivních klíčů může být nejvýše ' . self::MAX_ACTIVE . '. Nepoužívaný klíč nejdřív zneplatněte.');
            }
            $secret = "pk_{$kind}_" . bin2hex(random_bytes(16));
            Database::run($this->pdo, 'INSERT INTO site_keys (name, kind, key_hash, last4, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
                $name, $kind, Tokens::hash($secret), substr($secret, -4), $me->userId, $this->clock->nowDb(),
            ]);
            $id = (int) $this->pdo->lastInsertId();
            $this->audit->record($me->userId, 'site_key.create', 'site_key', $id, null, ['name' => $name, 'kind' => $kind, 'last4' => substr($secret, -4)], $ip);

            return ['key' => $this->find($id), 'secret' => $secret];
        });
    }

    /** @return array<string, mixed> */
    public function revoke(int $id, StaffSession $me, string $ip): array
    {
        return Database::transaction($this->pdo, function () use ($id, $me, $ip): array {
            $row = Database::run($this->pdo, 'SELECT id, revoked_at FROM site_keys WHERE id = ? FOR UPDATE', [$id])->fetch(\PDO::FETCH_ASSOC);
            if ($row === false) {
                throw new ApiError(404, 'not_found', 'Klíč nebyl nalezen.');
            }
            if ($row['revoked_at'] === null) {
                Database::run($this->pdo, 'UPDATE site_keys SET revoked_at = ?, revoked_by = ? WHERE id = ?', [$this->clock->nowDb(), $me->userId, $id]);
                $this->audit->record($me->userId, 'site_key.revoke', 'site_key', $id, null, null, $ip);
            }

            return $this->find($id);
        });
    }

    /**
     * The active key for a header value, or null (unknown, revoked, malformed).
     *
     * @return array{id: int, kind: string}|null
     */
    public function resolve(string $header): ?array
    {
        if (preg_match('/^pk_(live|test)_[0-9a-f]{32}$/', $header) !== 1) {
            return null;
        }
        $row = Database::run($this->pdo, 'SELECT id, kind FROM site_keys WHERE key_hash = ? AND revoked_at IS NULL', [Tokens::hash($header)])->fetch(\PDO::FETCH_ASSOC);

        return $row === false ? null : ['id' => (int) $row['id'], 'kind' => (string) $row['kind']];
    }

    /** @return array<string, mixed> */
    private function find(int $id): array
    {
        $row = Database::run($this->pdo, 'SELECT k.*, u.name AS created_by_name FROM site_keys k LEFT JOIN staff_users u ON u.id = k.created_by WHERE k.id = ?', [$id])->fetch(\PDO::FETCH_ASSOC);
        \assert(is_array($row));

        return self::view($row);
    }

    /**
     * @param array<string, mixed> $r
     *
     * @return array<string, mixed>
     */
    private static function view(array $r): array
    {
        $iso = static fn(mixed $v): ?string => is_string($v) ? (new \DateTimeImmutable($v, new \DateTimeZone('UTC')))->format(DATE_ATOM) : null;

        return [
            'id' => (int) $r['id'],
            'name' => (string) $r['name'],
            'kind' => (string) $r['kind'],
            'masked' => "pk_{$r['kind']}_…{$r['last4']}",
            'createdAt' => $iso($r['created_at']),
            'createdBy' => $r['created_by_name'] ?? null,
            'lastUsedAt' => $iso($r['last_used_at']),
            'lastOrigin' => $r['last_origin'],
            'active' => $r['revoked_at'] === null,
            'revokedAt' => $iso($r['revoked_at']),
        ];
    }
}
