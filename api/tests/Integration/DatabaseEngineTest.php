<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Support\Database;
use Bakery\Support\Settings;

/** Production runs MySQL 8.4 LTS; dev and test must run the same engine without MySQL warnings. */
final class DatabaseEngineTest extends DatabaseTestCase
{
    public function testRunsOnMysql84(): void
    {
        $version = (string) Database::run($this->pdo, 'SELECT VERSION()')->fetchColumn();

        self::assertStringNotContainsStringIgnoringCase('mariadb', $version);
        self::assertTrue(version_compare($version, '8.4.0', '>='), "MySQL 8.4+ expected, got {$version}");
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

    public function testNoUpsertUsesTheDeprecatedValuesFunction(): void
    {
        $offenders = [];
        $files = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator(dirname(__DIR__, 2) . '/src'));
        foreach ($files as $file) {
            if ($file instanceof \SplFileInfo && $file->getExtension() === 'php'
                && preg_match('/=\s*VALUES\s*\(/i', (string) file_get_contents($file->getPathname())) === 1) {
                $offenders[] = $file->getFilename();
            }
        }

        self::assertSame([], $offenders, 'use INSERT … VALUES (…) AS new ON DUPLICATE KEY UPDATE col = new.col');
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
