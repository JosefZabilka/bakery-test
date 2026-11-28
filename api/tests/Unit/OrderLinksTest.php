<?php

declare(strict_types=1);

namespace Bakery\Tests\Unit;

use Bakery\Reservations\OrderLinks;
use Bakery\Support\Config;
use PHPUnit\Framework\TestCase;

final class OrderLinksTest extends TestCase
{
    private const OLD = 'old-secret-0123456789-abcdefghijklmnopqrstuvwxyz';
    private const NEW = 'new-secret-0123456789-abcdefghijklmnopqrstuvwxyz';

    public function testTokenIsBoundToIdAndEmailAndSurvivesKeyRotation(): void
    {
        $old = new OrderLinks(new Config(['ORDER_LINK_SECRET' => self::OLD, 'ORDER_LINK_KEY_ID' => 'k1']), 'https://pekarnaulipy.cz');
        $token = $old->token(7, 'Jana@Example.cz');
        self::assertMatchesRegularExpression('/^k1\.[A-Za-z0-9_-]{43}$/', $token);
        self::assertTrue($old->verify($token, 7, 'jana@example.cz'));
        self::assertFalse($old->verify($token, 8, 'jana@example.cz'));
        self::assertFalse($old->verify($token, 7, 'petr@example.cz'));
        self::assertFalse($old->verify($token, 7, null));

        $rotated = new OrderLinks(new Config(['ORDER_LINK_SECRET' => self::NEW, 'ORDER_LINK_KEY_ID' => 'k2', 'ORDER_LINK_OLD_SECRETS' => 'k1:' . self::OLD]), 'https://pekarnaulipy.cz');
        self::assertTrue($rotated->verify($token, 7, 'jana@example.cz'), 'old links keep working');
        self::assertStringStartsWith('k2.', $rotated->token(7, 'jana@example.cz'));

        $dropped = new OrderLinks(new Config(['ORDER_LINK_SECRET' => self::NEW, 'ORDER_LINK_KEY_ID' => 'k2']), 'https://pekarnaulipy.cz');
        self::assertFalse($dropped->verify($token, 7, 'jana@example.cz'));
        self::assertSame('https://pekarnaulipy.cz/o/2407?t=k1.x&zrusit=1', $old->cancelUrl(2407, 'k1.x'));
    }

    public function testRefusesAWeakSecret(): void
    {
        $this->expectException(\RuntimeException::class);
        new OrderLinks(new Config(['ORDER_LINK_SECRET' => 'short']), 'https://pekarnaulipy.cz');
    }
}
