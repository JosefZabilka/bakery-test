<?php

declare(strict_types=1);

namespace Bakery\Tests\Unit;

use Bakery\Reservations\Cart;
use Bakery\Reservations\Customers;
use Bakery\Support\CzechFormat;
use PHPUnit\Framework\TestCase;

final class CzechFormatTest extends TestCase
{
    public function testFormats(): void
    {
        $nbsp = "\u{00A0}";
        self::assertSame("1{$nbsp}500{$nbsp}Kč", CzechFormat::money(1500));
        self::assertSame("so 28.{$nbsp}11.", CzechFormat::day(new \DateTimeImmutable('2026-11-28')));
        self::assertSame("pá 27.{$nbsp}11. 18:00", CzechFormat::dayTime(new \DateTimeImmutable('2026-11-27 17:00:00', new \DateTimeZone('UTC'))));
        self::assertSame('7:00–9:00', CzechFormat::window('07:00:00', '09:00:00'));
        self::assertSame(["1{$nbsp}kus", "3{$nbsp}kusy", "5{$nbsp}kusů"], [CzechFormat::pieces(1), CzechFormat::pieces(3), CzechFormat::pieces(5)]);
    }

    public function testPhoneNormalisation(): void
    {
        self::assertSame('+420601234567', Customers::normalizePhone('601 234 567'));
        self::assertSame('+420601234567', Customers::normalizePhone('00420 601-234-567'));
        self::assertSame('+421901234567', Customers::normalizePhone('+421 901 234 567'));
        self::assertNull(Customers::normalizePhone('12'));
        self::assertNull(Customers::normalizePhone('abc'));
    }

    public function testCartMergesLinesAndRejectsBadQuantities(): void
    {
        self::assertSame([['productId' => 2, 'qty' => 1], ['productId' => 5, 'qty' => 3]], Cart::parse([
            ['productId' => 5, 'qty' => 1], ['productId' => 2, 'qty' => 1], ['productId' => 5, 'qty' => 2],
        ]));
        foreach ([[['productId' => 1, 'qty' => 0]], [['productId' => 1, 'qty' => 1.5]], [['productId' => '1', 'qty' => 1]], ['x' => 1], []] as $bad) {
            try {
                Cart::parse($bad);
                self::fail('accepted ' . json_encode($bad));
            } catch (\Bakery\Http\ApiError $e) {
                self::assertSame(422, $e->status);
            }
        }
    }
}
