<?php

declare(strict_types=1);

namespace Bakery\Tests\Unit;

use Bakery\Support\Config;
use PHPUnit\Framework\TestCase;

final class ConfigTest extends TestCase
{
    public function testTypedGetters(): void
    {
        $config = new Config(['A' => 'x', 'B' => '1', 'L' => ' a, b ,,c ']);

        self::assertSame('x', $config->get('A'));
        self::assertSame('d', $config->get('MISSING', 'd'));
        self::assertTrue($config->bool('B'));
        self::assertFalse($config->bool('MISSING'));
        self::assertSame(['a', 'b', 'c'], $config->list('L'));
        self::assertSame('y', $config->with(['A' => 'y'])->get('A'));
    }

    public function testMissingValueThrows(): void
    {
        $this->expectException(\RuntimeException::class);
        (new Config([]))->get('NOPE');
    }

    public function testPathResolvesRelativeValuesAgainstTheRoot(): void
    {
        $config = new Config(['REL' => '../media', 'ABS' => '/srv/media', 'WIN' => 'C:\\media', 'EMPTY' => ' ']);

        self::assertSame('/www/api/../media', $config->path('REL', '/www/api/', '/d'));
        self::assertSame('/srv/media', $config->path('ABS', '/www/api', '/d'));
        self::assertSame('C:\\media', $config->path('WIN', '/www/api', '/d'));
        self::assertSame('/d', $config->path('EMPTY', '/www/api', '/d'));
        self::assertSame('/d', $config->path('MISSING', '/www/api', '/d'));
    }
}
