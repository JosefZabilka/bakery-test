<?php

declare(strict_types=1);

namespace Bakery\Tests\Unit;

use Bakery\Http\ApiError;
use Bakery\Settings\SecretBox;
use PHPUnit\Framework\TestCase;

final class SecretBoxTest extends TestCase
{
    private const KEY = 'base64:MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=';

    public function testRoundTripWithFreshNonces(): void
    {
        $box = new SecretBox(self::KEY);
        $a = $box->encrypt('tajné heslo');
        self::assertNotSame($a, $box->encrypt('tajné heslo'));
        self::assertSame('tajné heslo', $box->decrypt($a));
        self::assertSame('x', (new SecretBox(str_repeat('ab', 32)))->decrypt((new SecretBox(str_repeat('ab', 32)))->encrypt('x')), 'hex key');
    }

    public function testOtherKeyOrDamageGivesNull(): void
    {
        $stored = (new SecretBox(self::KEY))->encrypt('heslo');
        self::assertNull((new SecretBox('base64:' . base64_encode(str_repeat('z', 32))))->decrypt($stored));
        self::assertNull((new SecretBox(self::KEY))->decrypt(substr($stored, 0, -2) . 'AA'));
        self::assertNull((new SecretBox(self::KEY))->decrypt('heslo'));
        self::assertNull((new SecretBox(''))->decrypt($stored));
    }

    public function testMissingOrShortKeyRefusesToEncrypt(): void
    {
        foreach (['', 'base64:' . base64_encode('short'), 'not-a-key'] as $key) {
            self::assertFalse((new SecretBox($key))->available());
        }
        $this->expectException(ApiError::class);
        (new SecretBox(''))->encrypt('heslo');
    }
}
