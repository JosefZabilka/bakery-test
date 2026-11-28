<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

final class PublicReservationTest extends ShopTestCase
{
    public function testOfferShowsRemainingAndBadges(): void
    {
        $this->reserve(['items' => [['productId' => $this->bread, 'qty' => 2]]]);
        $data = $this->json($this->request('GET', '/api/v1/public/products?date=' . self::SAT));
        $byId = array_column($data['products'], null, 'id');

        self::assertTrue($data['bookable']);
        self::assertSame(3, $byId[$this->bread]['remaining']);
        self::assertSame('last', $byId[$this->bread]['availability']);
        self::assertNull($byId[$this->roll]['remaining']);
        self::assertSame('available', $byId[$this->roll]['availability']);
        self::assertArrayNotHasKey($this->hidden, $byId, 'hidden products stay off the web');

        // Vánočka bakes Fri + Sat only: on Monday it shows "Pečeme v pátek a v sobotu".
        $monday = array_column($this->json($this->request('GET', '/api/v1/public/products?date=2026-11-30'))['products'], null, 'id');
        self::assertSame('not_baked', $monday[$this->vanocka]['availability']);
        self::assertSame(0, $monday[$this->vanocka]['remaining']);
        self::assertSame([5, 6], $monday[$this->vanocka]['bakingDays']);
    }

    public function testGuestReservationIsStoredWithServerPricesAndQueuesE02(): void
    {
        $response = $this->submit(['items' => [['productId' => $this->bread, 'qty' => 2, 'priceCzk' => 1], ['productId' => $this->roll, 'qty' => 10]], 'note' => 'Nakrájet']);
        self::assertSame(201, $response->getStatusCode(), (string) $response->getBody());
        $r = $this->json($response)['reservation'];

        self::assertSame(2401, $r['number']);
        self::assertSame('new', $r['status']);
        self::assertSame(2 * 89 + 10 * 5, $r['totalCzk'], 'prices come from the DB, never from the client');
        self::assertSame(12, $r['pieces']);
        self::assertSame('2026-11-27T18:00:00+01:00', $r['cancelUntil']);
        self::assertSame('allowed', $r['cancelState']);
        self::assertStringStartsWith('http://localhost:5180/o/2401?t=k1.', $r['orderUrl']);
        self::assertStringEndsWith('&zrusit=1', $r['cancelUrl']);

        $mails = $this->outbox('E02');
        self::assertCount(1, $mails);
        self::assertSame('jana@example.cz', $mails[0]['to_email']);
        self::assertStringContainsString(htmlspecialchars($r['orderUrl'], ENT_QUOTES | ENT_HTML5), (string) $mails[0]['html_body']);
        self::assertStringContainsString($r['cancelUrl'], (string) $mails[0]['text_body']);
        self::assertStringContainsString('Zrušit sami můžete do: pá 27.' . "\u{00A0}" . '11. 18:00', (string) $mails[0]['text_body']);
        self::assertSame(1, $this->countRows("SELECT COUNT(*) FROM customers WHERE email = 'jana@example.cz' AND phone = '+420601234567'"));
        self::assertSame(1, $this->countRows("SELECT COUNT(*) FROM reservation_status_history WHERE action = 'create' AND actor = 'customer'"));
    }

    public function testOverLimitReturns409WithAdjustedCartAndStoresNothing(): void
    {
        $this->reserve(['items' => [['productId' => $this->bread, 'qty' => 4]]]);
        $response = $this->submit(['items' => [['productId' => $this->bread, 'qty' => 3], ['productId' => $this->roll, 'qty' => 2]], 'windowId' => $this->windowId(self::SAT, '09:00')]);

        self::assertSame(409, $response->getStatusCode());
        $error = $this->json($response)['error'];
        self::assertSame('stock_changed', $error['code']);
        self::assertSame([['productId' => $this->bread, 'qty' => 1], ['productId' => $this->roll, 'qty' => 2]], $error['cart']['items']);
        self::assertSame('reduced', $error['cart']['lines'][0]['issue']);
        self::assertSame(89 + 10, $error['cart']['totalCzk']);
        self::assertSame(1, $this->countRows('SELECT COUNT(*) FROM reservations'));
        self::assertSame(1, $this->countRows('SELECT COUNT(*) FROM email_outbox'));
    }

    public function testFullWindowReturns409AndOtherWindowsStillWork(): void
    {
        $nine = $this->windowId(self::SAT, '09:00');
        $this->reserve(['windowId' => $nine, 'items' => [['productId' => $this->roll, 'qty' => 1]]]);
        $this->reserve(['windowId' => $nine, 'items' => [['productId' => $this->roll, 'qty' => 1]]]);

        $response = $this->submit(['windowId' => $nine, 'items' => [['productId' => $this->roll, 'qty' => 1]]]);
        self::assertSame(409, $response->getStatusCode());
        self::assertSame('window_full', $this->json($response)['error']['code']);

        $windows = $this->json($this->request('GET', '/api/v1/public/pickup-windows?date=' . self::SAT));
        self::assertSame(['free', 'full'], array_column($windows['windows'], 'state'));
        self::assertFalse($windows['allFull']);
    }

    public function testCutoffIsSixPmTheDayBeforeInPragueTime(): void
    {
        $this->setClockPrague('2026-11-27 17:59:59');
        self::assertSame(201, $this->submit()->getStatusCode());

        $this->setClockPrague('2026-11-27 18:00:00');
        $response = $this->submit();
        self::assertSame(409, $response->getStatusCode());
        self::assertSame('day_unavailable', $this->json($response)['error']['code']);
        $days = array_column($this->json($this->request('GET', '/api/v1/public/days'))['days'], null, 'date');
        self::assertArrayNotHasKey('2026-11-27', $days);
        self::assertFalse($days[self::SAT]['bookable']);
        self::assertTrue($days['2026-11-29']['bookable']);
        self::assertSame('2026-11-29', $this->json($this->request('GET', '/api/v1/public/days'))['firstBookable']);
    }

    public function testDaysAheadClosedDaysAndPastDays(): void
    {
        $this->pdo->exec("INSERT INTO closed_days (date, note) VALUES ('2026-12-01', 'Inventura')");
        $days = array_column($this->json($this->request('GET', '/api/v1/public/days'))['days'], null, 'date');
        self::assertCount(7, $days);
        self::assertSame('closed_day', $days['2026-12-01']['closedReason']);
        self::assertFalse($days['2026-12-01']['bookable']);

        self::assertSame('day_unavailable', $this->json($this->submit(['date' => '2026-12-01']))['error']['code']);
        self::assertSame('day_unavailable', $this->json($this->submit(['date' => '2026-12-05']))['error']['code'], 'beyond 7 days ahead');
        self::assertSame('day_unavailable', $this->json($this->submit(['date' => '2026-11-27']))['error']['code'], 'today');
    }

    public function testIdempotencyKeyReturnsTheSameReservation(): void
    {
        $first = $this->submit([], 'key-abcdef-123');
        $second = $this->submit([], 'key-abcdef-123');
        self::assertSame(201, $second->getStatusCode());
        self::assertSame($this->json($first)['reservation']['number'], $this->json($second)['reservation']['number']);
        self::assertSame(1, $this->countRows('SELECT COUNT(*) FROM reservations'));
        self::assertCount(1, $this->outbox('E02'));

        $other = $this->submit(['note' => 'jiný obsah'], 'key-abcdef-123');
        self::assertSame(422, $other->getStatusCode());
        self::assertSame('idempotency_mismatch', $this->json($other)['error']['code']);
    }

    public function testKeyOfARejectedSubmitCanBeRetriedWithTheAdjustedCart(): void
    {
        $this->reserve(['items' => [['productId' => $this->bread, 'qty' => 5]]]);
        $rejected = $this->submit(['items' => [['productId' => $this->bread, 'qty' => 1], ['productId' => $this->roll, 'qty' => 3]]], 'retry-key-0001');
        self::assertSame(409, $rejected->getStatusCode());
        $retry = $this->submit(['items' => $this->json($rejected)['error']['cart']['items']], 'retry-key-0001');
        self::assertSame(201, $retry->getStatusCode());
        self::assertSame(15, $this->json($retry)['reservation']['totalCzk']);
    }

    public function testValidationAndUnavailableProducts(): void
    {
        $response = $this->submit(['customer' => ['name' => 'J', 'email' => 'neni-email'], 'items' => []]);
        self::assertSame(422, $response->getStatusCode());
        self::assertSame(['items', 'customer.name', 'customer.email'], array_keys($this->json($response)['error']['fields']));

        $hidden = $this->submit(['items' => [['productId' => $this->hidden, 'qty' => 1]]]);
        self::assertSame(409, $hidden->getStatusCode());
        self::assertSame('unavailable', $this->json($hidden)['error']['cart']['lines'][0]['issue']);

        $monday = $this->submit(['date' => '2026-11-30', 'items' => [['productId' => $this->vanocka, 'qty' => 1]]]);
        self::assertSame('not_baked', $this->json($monday)['error']['cart']['lines'][0]['issue']);

        $noCsrf = $this->request('POST', '/api/v1/public/reservations', $this->body(), [], false);
        self::assertSame(403, $noCsrf->getStatusCode());
    }

    public function testCartValidateReturnsAdjustedCartAndDeadline(): void
    {
        $this->reserve(['items' => [['productId' => $this->bread, 'qty' => 4]]]);
        $data = $this->json($this->request('POST', '/api/v1/public/cart/validate', [
            'date' => self::SAT,
            'items' => [['productId' => $this->bread, 'qty' => 3], ['productId' => $this->vanocka, 'qty' => 20]],
        ]));
        self::assertTrue($data['cart']['changed']);
        self::assertSame([['productId' => $this->bread, 'qty' => 1], ['productId' => $this->vanocka, 'qty' => 10]], $data['cart']['items']);
        // 1 bread + 10 vánočka = 1 379 Kč, 11 pieces: not large, so the day-before rule.
        self::assertFalse($data['large']);
        self::assertSame('2026-11-27T18:00:00+01:00', $data['cancelUntil']);

        $settings = $this->json($this->request('GET', '/api/v1/public/settings'));
        self::assertSame(['daysBefore' => 1, 'time' => '18:00'], $settings['selfCancel']['rule']);
        self::assertSame('18:00', $settings['ordering']['cutoffTime']);
    }
}
