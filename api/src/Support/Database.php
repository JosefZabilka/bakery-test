<?php

declare(strict_types=1);

namespace Bakery\Support;

final class Database
{
    public static function connect(Config $config, ?string $name = null): \PDO
    {
        $dsn = sprintf(
            'mysql:host=%s;port=%d;dbname=%s;charset=utf8mb4',
            $config->get('DB_HOST'),
            (int) $config->get('DB_PORT', '3306'),
            $name ?? $config->get('DB_NAME'),
        );
        $pdo = new \PDO($dsn, $config->get('DB_USER'), $config->get('DB_PASS', ''), [
            \PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION,
            \PDO::ATTR_DEFAULT_FETCH_MODE => \PDO::FETCH_ASSOC,
            \PDO::ATTR_EMULATE_PREPARES => false,
            \PDO::ATTR_STRINGIFY_FETCHES => false,
            \PDO::ATTR_TIMEOUT => 5,
        ]);
        // All *_at columns are UTC; business dates are computed in PHP in Europe/Prague.
        $pdo->exec("SET time_zone = '+00:00'");

        return $pdo;
    }

    /**
     * Prepared statement, executed. PDO runs in exception mode, so false never comes back;
     * this keeps that guarantee visible to static analysis.
     *
     * @param list<mixed> $params
     */
    public static function run(\PDO $pdo, string $sql, array $params = []): \PDOStatement
    {
        $stmt = $pdo->prepare($sql);
        if ($stmt === false || !$stmt->execute($params)) {
            throw new \RuntimeException('Query failed: ' . $sql);
        }

        return $stmt;
    }

    /**
     * @template T
     * @param callable(\PDO): T $fn
     * @return T
     */
    public static function transaction(\PDO $pdo, callable $fn): mixed
    {
        $pdo->beginTransaction();
        try {
            $result = $fn($pdo);
            $pdo->commit();

            return $result;
        } catch (\Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }
    }
}
