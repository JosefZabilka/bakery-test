<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Support\Database;

/** Guest order page and self-cancel from the signed link (G-M01–G-M10). */
final class GuestOrderLinkTest extends ShopTestCase
{
    public function testDetailNeedsTheRightTokenAndHasPrivateHeaders(): void
    {
        $r = $this->reserve();
        $ok = $this->request('GET', "/api/v1/public/reservations/{$r['number']}?t=" . rawurlencode($r['token']));
        self::assertSame(200, $ok->getStatusCode());
        self::assertSame('no-referrer', $ok->getHeaderLine('Referrer-Policy'));
        self::assertSame('noindex, nofollow', $ok->getHeaderLine('X-Robots-Tag'));
        self::assertSame('no-store', $ok->getHeaderLine('Cache-Control'));
        $view = $this->json($ok)['reservation'];
        self::assertSame('allowed', $view['cancelState']);
        self::assertArrayNotHasKey('email', $view['customer'], 'no contact data beyond the name');
        // «odesláno čt 26. 11. ve 20:14» on the guest page: Prague time with offset (test clock Fri 27 Nov 11:00).
        self::assertMatchesRegularExpression('/^2026-11-27T\d\d:\d\d:\d\d\+01:00$/', (string) $view['createdAt']);

        $forged = substr($r['token'], 0, -2) . (str_ends_with($r['token'], 'AA') ? 'BB' : 'AA');
        foreach (["?t={$forged}", '', '?t=k1.short', '?t=k9.' . substr($r['token'], 3)] as $query) {
            $response = $this->request('GET', "/api/v1/public/reservations/{$r['number']}{$query}");
            self::assertSame(404, $response->getStatusCode(), $query);
            self::assertSame('invalid_link', $this->json($response)['error']['code']);
        }
        // Someone else's valid token does not open this order.
        $other = $this->reserve(['customer' => ['name' => 'Petr', 'email' => 'petr@example.cz']]);
        self::assertSame(404, $this->request('GET', "/api/v1/public/reservations/{$r['number']}?t=" . rawurlencode($other['token']))->getStatusCode());
        self::assertSame(404, $this->request('GET', '/api/v1/public/reservations/99999?t=' . rawurlencode($r['token']))->getStatusCode());
    }

    public function testLinkExpiresThirtyDaysAfterPickup(): void
    {
        $r = $this->reserve();
        $url = "/api/v1/public/reservations/{$r['number']}?t=" . rawurlencode($r['token']);
        $this->setClockPrague('2026-12-28 23:59:59');
        self::assertSame(200, $this->request('GET', $url)->getStatusCode());
        $this->setClockPrague('2026-12-29 00:00:00');
        $response = $this->request('GET', $url);
        self::assertSame(410, $response->getStatusCode());
        self::assertSame('link_expired', $this->json($response)['error']['code']);
        // A wrong token stays 404 even then.
        self::assertSame(404, $this->request('GET', "/api/v1/public/reservations/{$r['number']}?t=k1.xyz")->getStatusCode());
    }

    public function testCustomerCancelsBeforeTheDeadlineAndStockComesBack(): void
    {
        $r = $this->reserve(['items' => [['productId' => $this->bread, 'qty' => 5]]]);
        self::assertSame(0, $this->remaining($this->bread));

        $this->setClockPrague('2026-11-27 17:59:59');
        $response = $this->cancel($r);
        self::assertSame(200, $response->getStatusCode(), (string) $response->getBody());
        $view = $this->json($response)['reservation'];
        self::assertSame('cancelled', $view['status']);
        self::assertSame('cancelled', $view['cancelState']);
        self::assertSame('customer', $view['cancelSource']);
        self::assertSame(5, $this->remaining($this->bread));

        $mail = $this->outbox('E07b');
        self::assertCount(1, $mail);
        self::assertStringContainsString('jste zrušili', (string) $mail[0]['text_body']);
        self::assertSame(1, $this->countRows("SELECT COUNT(*) FROM reservation_status_history WHERE action = 'cancel' AND actor = 'customer' AND staff_user_id IS NULL"));
        self::assertSame(1, $this->countRows("SELECT COUNT(*) FROM audit_log WHERE action = 'reservation.cancel_by_customer' AND staff_user_id IS NULL"));

        // Double submit / repeated call: same answer, nothing new.
        $again = $this->cancel($r);
        self::assertSame(200, $again->getStatusCode());
        self::assertTrue($this->json($again)['alreadyCancelled']);
        self::assertCount(1, $this->outbox('E07b'));
    }

    public function testCancelAtSixPmTheDayBeforeIsTooLate(): void
    {
        $r = $this->reserve();
        $this->setClockPrague('2026-11-27 18:00:00');
        $response = $this->cancel($r);
        self::assertSame(409, $response->getStatusCode());
        $error = $this->json($response)['error'];
        self::assertSame('deadline_passed', $error['code']);
        self::assertSame('deadline_passed', $error['reservation']['cancelState']);
        self::assertSame('new', $this->reservationStatus());
        self::assertCount(0, $this->outbox('E07b'));
    }

    public function testLargeOrderRuleTwoDaysBefore(): void
    {
        $monday = '2026-11-30';
        $nine = $this->windowId($monday, '09:00');
        // 19 pieces, 95 Kč: normal order, the day before at 18:00.
        $small = $this->reserve(['date' => $monday, 'items' => [['productId' => $this->roll, 'qty' => 19]]]);
        self::assertSame('2026-11-29T18:00:00+01:00', $small['cancelUntil']);
        // 20 pieces: large, two days before at 18:00.
        $byQty = $this->reserve(['date' => $monday, 'windowId' => $nine, 'items' => [['productId' => $this->roll, 'qty' => 20]]]);
        self::assertSame('2026-11-28T18:00:00+01:00', $byQty['cancelUntil']);

    }

    public function testLargeOrderByTotalPrice(): void
    {
        Database::run($this->pdo, 'UPDATE products SET default_daily_limit = 20 WHERE id = ?', [$this->vanocka]);
        // 12 × 129 = 1 548 Kč with 12 pieces: large by price.
        $r = $this->reserve(['items' => [['productId' => $this->vanocka, 'qty' => 12]]]);
        self::assertSame('2026-11-26T18:00:00+01:00', $r['cancelUntil']);
        self::assertSame('deadline_passed', $r['cancelState']);
        self::assertSame('deadline_passed', $this->json($this->cancel($r))['error']['code']);
        // 8 × 129 = 1 032 Kč: normal.
        $n = $this->reserve(['windowId' => $this->windowId(self::SAT, '09:00'), 'items' => [['productId' => $this->vanocka, 'qty' => 8]]]);
        self::assertSame('2026-11-27T18:00:00+01:00', $n['cancelUntil']);
    }

    public function testSelfCancelSwitchedOffAndStaffOrPickedUpStates(): void
    {
        $r = $this->reserve();
        Database::run($this->pdo, "UPDATE settings SET `value` = '0' WHERE `key` = 'self_cancel_enabled'");
        $this->setClockPrague('2026-11-27 11:00:00');
        $response = $this->cancel($r);
        self::assertSame(409, $response->getStatusCode());
        self::assertSame('deadline_passed', $this->json($response)['error']['code']);
        self::assertSame('disabled', $this->json($response)['error']['reservation']['cancelState']);
        Database::run($this->pdo, "UPDATE settings SET `value` = '1' WHERE `key` = 'self_cancel_enabled'");
        $this->setClockPrague('2026-11-27 11:00:00');

        Database::run($this->pdo, "UPDATE reservations SET status = 'picked_up'");
        self::assertSame('picked_up', $this->json($this->cancel($r))['error']['code']);

        Database::run($this->pdo, "UPDATE reservations SET status = 'cancelled', cancel_source = 'staff'");
        self::assertSame('already_cancelled', $this->json($this->cancel($r))['error']['code']);
    }

    public function testCancelIsRateLimitedAndNeedsCsrf(): void
    {
        $r = $this->reserve();
        $noCsrf = $this->request('POST', "/api/v1/public/reservations/{$r['number']}/cancel", ['t' => $r['token']], [], false);
        self::assertSame(403, $noCsrf->getStatusCode());

        for ($i = 0; $i < 10; $i++) {
            self::assertSame(404, $this->request('POST', "/api/v1/public/reservations/{$r['number']}/cancel", ['t' => 'k1.guess' . $i])->getStatusCode());
        }
        $blocked = $this->cancel($r);
        self::assertSame(429, $blocked->getStatusCode());
        self::assertSame('new', $this->reservationStatus());
    }

    public function testIcsDownload(): void
    {
        $r = $this->reserve(['windowId' => $this->windowId(self::SAT, '09:00')]);
        $response = $this->request('GET', "/api/v1/public/reservations/{$r['number']}.ics?t=" . rawurlencode($r['token']));
        self::assertSame(200, $response->getStatusCode());
        self::assertStringStartsWith('text/calendar', $response->getHeaderLine('Content-Type'));
        $ics = (string) $response->getBody();
        self::assertStringContainsString("DTSTART:20261128T080000Z\r\n", $ics);
        self::assertStringContainsString("DTEND:20261128T100000Z\r\n", $ics);
        self::assertSame(404, $this->request('GET', "/api/v1/public/reservations/{$r['number']}.ics?t=k1.nope")->getStatusCode());
    }

    private function reservationStatus(): string
    {
        return (string) Database::run($this->pdo, 'SELECT status FROM reservations')->fetchColumn();
    }

    /** @param array<string, mixed> $r */
    private function cancel(array $r): \Psr\Http\Message\ResponseInterface
    {
        return $this->request('POST', "/api/v1/public/reservations/{$r['number']}/cancel", ['t' => $r['token']]);
    }
}
