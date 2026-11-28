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
        // Every statement sees the latest committed rows. Stock checks rely on it: they lock
        // the product/window rows first and then sum what is reserved (see StockGuard).
        $pdo->exec('SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED');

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
     * All rows of a prepared query as a list of column → value maps.
     *
     * @param list<mixed> $params
     * @return list<array<string, mixed>>
     */
    public static function all(\PDO $pdo, string $sql, array $params = []): array
    {
        $rows = [];
        foreach (self::run($pdo, $sql, $params)->fetchAll(\PDO::FETCH_ASSOC) as $row) {
            \assert(is_array($row));
            $rows[] = $row;
        }

        return $rows;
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

    /**
     * A transaction that is retried when MariaDB picks it as a deadlock victim or a lock
     * wait times out (parallel submits on the same products/window).
     *
     * @template T
     * @param callable(\PDO): T $fn
     * @return T
     */
    public static function retryingTransaction(\PDO $pdo, callable $fn, int $attempts = 4): mixed
    {
        for ($try = 1; ; $try++) {
            try {
                return self::transaction($pdo, $fn);
            } catch (\PDOException $e) {
                $code = (int) ($e->errorInfo[1] ?? 0);
                if ($try >= $attempts || !in_array($code, [1205, 1213], true)) {
                    throw $e;
                }
                usleep(random_int(5_000, 40_000) * $try);
            }
        }
    }

    /**
     * "?, ?, ?" for an IN (…) list of bound values. Only the count is built into SQL.
     *
     * @param array<mixed> $values
     */
    public static function placeholders(array $values): string
    {
        if ($values === []) {
            throw new \InvalidArgumentException('Empty IN list');
        }

        return implode(', ', array_fill(0, count($values), '?'));
    }
}
