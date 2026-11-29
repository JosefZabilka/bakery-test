<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Support\Database;
use Bakery\Support\DatabaseServer;
use Bakery\Support\Settings;

/**
 * Production runs MySQL 8 (dev and CI too); customers' hosts may run MariaDB 10.3+ or MySQL 5.6.5+.
 * CI runs this suite on each, so the SQL must stay in what all of them support, without warnings.
 */
final class DatabaseEngineTest extends DatabaseTestCase
{
    public function testRunsOnASupportedServer(): void
    {
        $server = DatabaseServer::of($this->pdo);

        self::assertTrue($server->isSupported(), $server->name() . ' is below the supported minimum');
        self::assertNull($server->problem());
    }

    public function testJobQueueLockMatchesTheServer(): void
    {
        $server = DatabaseServer::of($this->pdo);
        $this->pdo->beginTransaction();
        try {
            // Fails with a syntax error when SKIP LOCKED is offered to a server without it.
            Database::run($this->pdo, 'SELECT id FROM email_outbox ORDER BY id LIMIT 1 ' . $server->lockForClaim())->fetchAll();
        } finally {
            $this->pdo->rollBack();
        }

        self::assertSame($server->supportsSkipLocked(), str_ends_with($server->lockForClaim(), 'SKIP LOCKED'));
    }

    public function testJsonColumnsUseTheNativeTypeWhereTheServerHasOne(): void
    {
        $type = Database::run($this->pdo, "SELECT data_type FROM information_schema.columns
            WHERE table_schema = DATABASE() AND table_name = 'export_jobs' AND column_name = 'params_json'")->fetchColumn();
        $server = DatabaseServer::of($this->pdo);

        // MariaDB reports its JSON alias as longtext; MySQL 5.6 gets longtext from JsonColumns.
        self::assertSame($server->supportsJsonType() && !$server->mariaDb ? 'json' : 'longtext', strtolower((string) $type));
    }

    public function testAccentInsensitiveSearchCollationExists(): void
    {
        $match = Database::run($this->pdo, 'SELECT CONVERT(? USING utf8mb4) COLLATE ' . DatabaseServer::SEARCH_COLLATION . ' LIKE ?', ['Dvořák Čermák', '%dvorak cermak%'])->fetchColumn();

        self::assertSame(1, (int) $match);
    }

    public function testEveryTableUsesCzechCollation(): void
    {
        $other = Database::all($this->pdo, "SELECT table_name, table_collation FROM information_schema.tables
            WHERE table_schema = DATABASE() AND table_name <> 'migrations' AND table_collation <> 'utf8mb4_czech_ci'");

        self::assertSame([], $other);
    }

    public function testColumnsAreNotNullUnlessTheMigrationSaysSo(): void
    {
        $nullable = Database::run($this->pdo, "SELECT CONCAT(table_name, '.', column_name), is_nullable FROM information_schema.columns
            WHERE table_schema = DATABASE() AND CONCAT(table_name, '.', column_name) IN
            ('products.name', 'products.price_czk', 'products.description', 'reservations.status', 'reservations.number', 'role_permissions.role_id')")
            ->fetchAll(\PDO::FETCH_KEY_PAIR);
        ksort($nullable);

        self::assertSame([
            'products.description' => 'YES',
            'products.name' => 'NO',
            'products.price_czk' => 'NO',
            'reservations.number' => 'YES',
            'reservations.status' => 'NO',
            'role_permissions.role_id' => 'NO',
        ], $nullable);
    }

    public function testUpsertsUpdateWithoutDeprecationWarnings(): void
    {
        $settings = new Settings($this->pdo);
        self::assertSame([], $this->warningsOf(fn() => $settings->set('shop_name', 'Pekárna Nová', '2026-11-27 10:00:00')));

        self::assertSame('Pekárna Nová', (new Settings($this->pdo))->get('shop_name'));
    }

    public function testSqlAvoidsServerSpecificSyntax(): void
    {
        $rules = [
            '/=\s*VALUES\s*\(/i' => 'VALUES() in upserts is deprecated in MySQL 8: repeat the bound value (col = ?)',
            '/\)\s*AS\s+new\b/i' => 'the upsert row alias needs MySQL 8.0.19 (no MariaDB): repeat the bound value (col = ?)',
            '/utf8mb4_0900_/i' => 'utf8mb4_0900_* collations exist only on MySQL 8: use DatabaseServer::SEARCH_COLLATION',
            '/SKIP\s+LOCKED/i' => 'SKIP LOCKED needs MySQL 8 / MariaDB 10.6: use DatabaseServer::lockForClaim()',
            '/\bJSON_[A-Z]+\s*\(/' => 'JSON SQL functions do not exist on MySQL 5.6: decode in PHP',
            "/addColumn\('\w+',\s*'json'/" => 'a json column fails on MySQL 5.6: use ...$this->json() (JsonColumns)',
        ];
        $offenders = [];
        foreach (['src', 'db', 'bin', 'public'] as $dir) {
            $files = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator(dirname(__DIR__, 2) . '/' . $dir));
            foreach ($files as $file) {
                if (!$file instanceof \SplFileInfo || $file->getExtension() !== 'php' || $file->getFilename() === 'DatabaseServer.php') {
                    continue;
                }
                $code = (string) file_get_contents($file->getPathname());
                foreach ($rules as $pattern => $why) {
                    if (preg_match($pattern, $code) === 1) {
                        $offenders[] = $file->getFilename() . ': ' . $why;
                    }
                }
            }
        }

        self::assertSame([], $offenders);
    }

    /**
     * Runs $fn over the text protocol and returns what SHOW WARNINGS says after it. MySQL reports
     * parse-time warnings such as the deprecated VALUES() only on prepare, so native prepared
     * statements would hide them.
     *
     * @return list<array<string, mixed>>
     */
    private function warningsOf(callable $fn): array
    {
        $this->pdo->setAttribute(\PDO::ATTR_EMULATE_PREPARES, true);
        try {
            $fn();
            $stmt = $this->pdo->query('SHOW WARNINGS');
            self::assertNotFalse($stmt);

            return array_values(array_filter($stmt->fetchAll(\PDO::FETCH_ASSOC), 'is_array'));
        } finally {
            $this->pdo->setAttribute(\PDO::ATTR_EMULATE_PREPARES, false);
        }
    }
}
