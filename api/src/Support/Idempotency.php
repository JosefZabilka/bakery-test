<?php

declare(strict_types=1);

namespace Bakery\Support;

use Bakery\Http\ApiError;

/**
 * Idempotency-Key for POSTs that create something (double tap, retried request).
 * claim() runs inside the business transaction: the key row commits or rolls back with
 * it. A parallel duplicate waits on the primary key until the first one is done, then
 * gets the stored response; after a rollback (e.g. 409) the same key can be used again.
 */
final class Idempotency
{
    public function __construct(private readonly \PDO $pdo, private readonly Clock $clock) {}

    /**
     * @param array<string, mixed> $request
     * @return array{status: int, body: array<string, mixed>}|null the stored response of an earlier identical call
     */
    public function claim(string $scope, string $key, array $request): ?array
    {
        if (!preg_match('/^[A-Za-z0-9_-]{8,100}$/', $key)) {
            throw new ApiError(400, 'invalid_idempotency_key', 'Neplatný klíč požadavku.');
        }
        $keyHash = hash('sha256', $scope . ':' . $key);
        $requestHash = hash('sha256', (string) json_encode($request));
        try {
            Database::run($this->pdo, 'INSERT INTO idempotency_keys (key_hash, scope, request_hash, created_at) VALUES (?, ?, ?, ?)', [
                $keyHash, $scope, $requestHash, $this->clock->nowDb(),
            ]);
            if (random_int(1, 100) === 1) {
                // Keys only guard against double submits and retries: a week is plenty.
                Database::run($this->pdo, 'DELETE FROM idempotency_keys WHERE created_at < ? AND response_body IS NOT NULL', [
                    $this->clock->now()->modify('-7 days')->format(Clock::DB_FORMAT),
                ]);
            }

            return null;
        } catch (\PDOException $e) {
            if ((int) ($e->errorInfo[1] ?? 0) !== 1062) {
                throw $e;
            }
        }
        $row = Database::run($this->pdo, 'SELECT request_hash, response_status, response_body FROM idempotency_keys WHERE key_hash = ?', [$keyHash])->fetch();
        if (!is_array($row) || $row['response_body'] === null) {
            throw new ApiError(409, 'request_in_progress', 'Objednávku už odesíláme, chvilku strpení.');
        }
        if (!hash_equals((string) $row['request_hash'], $requestHash)) {
            throw new ApiError(422, 'idempotency_mismatch', 'Tento požadavek už byl odeslán s jiným obsahem.');
        }
        $body = json_decode((string) $row['response_body'], true);

        return ['status' => (int) $row['response_status'], 'body' => is_array($body) ? $body : []];
    }

    /** @param array<string, mixed> $body */
    public function store(string $scope, string $key, int $status, array $body): void
    {
        Database::run($this->pdo, 'UPDATE idempotency_keys SET response_status = ?, response_body = ? WHERE key_hash = ?', [
            $status, json_encode($body, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR), hash('sha256', $scope . ':' . $key),
        ]);
    }
}
