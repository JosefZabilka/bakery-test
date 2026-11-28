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
}
