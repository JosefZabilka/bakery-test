<?php

declare(strict_types=1);

namespace Bakery\Tests\Unit;

use Bakery\Support\DatabaseServer;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class DatabaseServerTest extends TestCase
{
    /** @return iterable<string, array{string, string, bool, bool}> raw VERSION(), name, supported, skip locked */
    public static function servers(): iterable
    {
        yield 'MySQL 8.4' => ['8.4.13', 'MySQL 8.4.13', true, true];
        yield 'MySQL 8.0 old' => ['8.0.0-dmr-log', 'MySQL 8.0.0', true, false];
        yield 'MySQL 5.7' => ['5.7.44-log', 'MySQL 5.7.44', true, false];
        yield 'MySQL 5.7 before JSON' => ['5.7.7-rc', 'MySQL 5.7.7', false, false];
        yield 'MySQL 5.6 (customer host)' => ['5.6.51', 'MySQL 5.6.51', false, false];
        yield 'MariaDB 10.3' => ['10.3.39-MariaDB-1:10.3.39+maria~ubu2004', 'MariaDB 10.3.39', true, false];
        yield 'MariaDB 10.6 behind 5.5.5 prefix' => ['5.5.5-10.6.18-MariaDB-log', 'MariaDB 10.6.18', true, true];
        yield 'MariaDB 11.4' => ['11.4.14-MariaDB-ubu2404', 'MariaDB 11.4.14', true, true];
        yield 'MariaDB 10.2' => ['10.2.44-MariaDB', 'MariaDB 10.2.44', false, false];
    }

    #[DataProvider('servers')]
    public function testReadsTheServerFromVersion(string $raw, string $name, bool $supported, bool $skipLocked): void
    {
        $server = DatabaseServer::fromVersion($raw);

        self::assertSame($name, $server->name());
        self::assertSame($supported, $server->isSupported());
        self::assertSame($skipLocked, $server->supportsSkipLocked());
        self::assertSame($skipLocked ? 'FOR UPDATE SKIP LOCKED' : 'FOR UPDATE', $server->lockForClaim());
        self::assertSame($supported, $server->problem() === null);
    }

    public function testExplainsInCzechWhatTheOldMysqlLacks(): void
    {
        $problem = (string) DatabaseServer::fromVersion('5.6.51')->problem();

        self::assertStringContainsString('Databáze je MySQL 5.6.51.', $problem);
        self::assertStringContainsString('MySQL 5.7.8 nebo novější', $problem);
        self::assertStringContainsString('MariaDB 10.3 nebo novější', $problem);
        self::assertStringContainsString('neumí sloupce typu JSON', $problem);
        self::assertStringContainsString('Požádejte hosting', $problem);
    }

    public function testOldMariaDbGetsTheMinimumWithoutTheJsonRemark(): void
    {
        $problem = (string) DatabaseServer::fromVersion('10.1.48-MariaDB')->problem();

        self::assertStringContainsString('Databáze je MariaDB 10.1.48.', $problem);
        self::assertStringNotContainsString('JSON', $problem);
    }
}
