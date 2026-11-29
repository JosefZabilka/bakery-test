<?php

declare(strict_types=1);

namespace Bakery\Tests\Unit;

use Bakery\Support\DatabaseServer;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class DatabaseServerTest extends TestCase
{
    /** @return iterable<string, array{string, string, bool, bool, bool}> raw VERSION(), name, supported, JSON type, skip locked */
    public static function servers(): iterable
    {
        yield 'MySQL 8.4' => ['8.4.13', 'MySQL 8.4.13', true, true, true];
        yield 'MySQL 8.0 old' => ['8.0.0-dmr-log', 'MySQL 8.0.0', true, true, false];
        yield 'MySQL 5.7' => ['5.7.44-log', 'MySQL 5.7.44', true, true, false];
        yield 'MySQL 5.7 before JSON' => ['5.7.7-rc', 'MySQL 5.7.7', true, false, false];
        yield 'MySQL 5.6 (customer host)' => ['5.6.51', 'MySQL 5.6.51', true, false, false];
        yield 'MySQL 5.6 before DATETIME defaults' => ['5.6.4-m7', 'MySQL 5.6.4', false, false, false];
        yield 'MySQL 5.5' => ['5.5.62-log', 'MySQL 5.5.62', false, false, false];
        yield 'MariaDB 10.3' => ['10.3.39-MariaDB-1:10.3.39+maria~ubu2004', 'MariaDB 10.3.39', true, true, false];
        yield 'MariaDB 10.6 behind 5.5.5 prefix' => ['5.5.5-10.6.18-MariaDB-log', 'MariaDB 10.6.18', true, true, true];
        yield 'MariaDB 11.4' => ['11.4.14-MariaDB-ubu2404', 'MariaDB 11.4.14', true, true, true];
        yield 'MariaDB 10.2' => ['10.2.44-MariaDB', 'MariaDB 10.2.44', false, true, false];
    }

    #[DataProvider('servers')]
    public function testReadsTheServerFromVersion(string $raw, string $name, bool $supported, bool $json, bool $skipLocked): void
    {
        $server = DatabaseServer::fromVersion($raw);

        self::assertSame($name, $server->name());
        self::assertSame($supported, $server->isSupported());
        self::assertSame($json, $server->supportsJsonType());
        self::assertSame($skipLocked, $server->supportsSkipLocked());
        self::assertSame($skipLocked ? 'FOR UPDATE SKIP LOCKED' : 'FOR UPDATE', $server->lockForClaim());
        self::assertSame($supported, $server->problem() === null);
    }

    public function testExplainsInCzechWhichVersionsAreNeeded(): void
    {
        $problem = (string) DatabaseServer::fromVersion('5.5.62')->problem();

        self::assertStringContainsString('Databáze je MySQL 5.5.62.', $problem);
        self::assertStringContainsString('MySQL 5.6.5 nebo novější', $problem);
        self::assertStringContainsString('MariaDB 10.3 nebo novější', $problem);
        self::assertStringContainsString('Požádejte hosting', $problem);
        self::assertStringContainsString('Databáze je MariaDB 10.1.48.', (string) DatabaseServer::fromVersion('10.1.48-MariaDB')->problem());
    }
}
