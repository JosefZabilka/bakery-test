<?php

declare(strict_types=1);

namespace Bakery\Support;

use Phinx\Db\Adapter\MysqlAdapter;
use Phinx\Migration\AbstractMigration;

/**
 * JSON columns for migrations on any supported server: a native JSON column where the server
 * has one (MySQL 5.7.8+, MariaDB, where it is LONGTEXT with a json_valid check), LONGTEXT on
 * MySQL 5.6. The app writes json_encode() output and decodes in PHP, so both behave the same.
 *
 *     ->addColumn('params_json', ...$this->json(['null' => true]))
 *
 * @phpstan-require-extends AbstractMigration
 */
trait JsonColumns
{
    /**
     * Column type and options for addColumn()/changeColumn().
     *
     * @param array<string, mixed> $options
     * @return array{0: string, 1: array<string, mixed>}
     */
    protected function json(array $options = []): array
    {
        $row = $this->fetchRow('SELECT VERSION() AS v');
        if (is_array($row) && !DatabaseServer::fromVersion((string) $row['v'])->supportsJsonType()) {
            return ['text', $options + ['limit' => MysqlAdapter::TEXT_LONG]];
        }

        return ['json', $options];
    }
}
