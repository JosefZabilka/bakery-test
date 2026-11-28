<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

/**
 * Website side of phase 6: rules + pause, area check (Q18 list, no geocoding), 1-hour slots
 * with capacity (Q19) and the checks of a delivery reservation (minimum, fee, deadline, area).
 */
final class DeliveryRulesTest extends DeliveryTestCase
{
    public function testPublicRulesAndSettingsShowTheLiveValues(): void
    {
        $d = $this->getJson('/api/v1/public/delivery')['delivery'];
        self::assertTrue($d['enabled']);
        self::assertTrue($d['available']);
        self::assertSame([500, 99, 1000, 5, 30, 2], [$d['minOrderCzk'], $d['feeCzk'], $d['freeFromCzk'], $d['areaKm'], $d['windowMinutes'], $d['replyWithinHours']]);
        self::assertSame(['daysBefore' => 1, 'time' => '18:00'], $d['orderDeadline']);
        self::assertSame(['active' => false, 'until' => null, 'resumesOn' => null, 'message' => null], $d['paused']);
        self::assertSame(['11000', '12000'], array_column($d['area'], 'postcode'), 'only places within the radius');

        $settings = $this->getJson('/api/v1/public/settings');
        self::assertSame(500, $settings['delivery']['minOrderCzk']);
        self::assertTrue($settings['delivery']['available']);
    }

    public function testAddressCheckUsesTheAreaList(): void
    {
        $check = fn(array $a): array => $this->send('POST', '/api/v1/public/delivery/check-address', $a, 200);

        $whole = $check(['street' => 'Národní 5', 'city' => 'Praha', 'postcode' => '110 00']);
        self::assertEquals([true, 2.0, null], [$whole['inArea'], $whole['distanceKm'], $whole['reason']]); // JSON drops the .0
        // Street entries match without case/diacritics and ignore the house number.
        self::assertTrue($check(['street' => 'lipova 12/3a', 'city' => 'Praha', 'postcode' => '12000'])['inArea']);
        $other = $check(['street' => 'Jiná 1', 'city' => 'Praha', 'postcode' => '12000']);
        self::assertSame([false, 'not_listed'], [$other['inArea'], $other['reason']]);
        $far = $check(['street' => 'Plzeňská 1', 'city' => 'Praha', 'postcode' => '15000']);
        self::assertEquals([false, 'too_far', 9.0], [$far['inArea'], $far['reason'], $far['distanceKm']]);
        self::assertStringContainsString('do 5 km', (string) $far['message']);

        $bad = $this->send('POST', '/api/v1/public/delivery/check-address', ['street' => 'X', 'city' => '', 'postcode' => '12'], 422);
        self::assertSame(['street', 'city', 'postcode'], array_keys($bad['error']['fields']));
    }

    public function testSlotsShowFreePlacesAndFillUp(): void
    {
        $day = $this->getJson('/api/v1/public/delivery-slots?date=' . self::SAT);
        self::assertTrue($day['available']);
        self::assertSame([['09:00', 2, 'free'], ['10:00', 1, 'free']], array_map(static fn(array $s): array => [$s['start'], $s['free'], $s['state']], $day['slots']));

        $this->reserveDelivery(['delivery' => ['slotId' => $this->slotId(self::SAT, '10:00')] + $this->deliveryBody()['delivery']]);
        $day = $this->getJson('/api/v1/public/delivery-slots?date=' . self::SAT);
        self::assertSame([2, 0], array_column($day['slots'], 'free'));
        self::assertSame('full', $day['slots'][1]['state']);

        $full = $this->submitDelivery(['delivery' => ['slotId' => $this->slotId(self::SAT, '10:00')] + $this->deliveryBody()['delivery'], 'customer' => ['name' => 'Petr Malý', 'email' => 'petr@example.cz']]);
        self::assertSame(409, $full->getStatusCode());
        self::assertSame('slot_full', $this->json($full)['error']['code']);

        // A cancelled order frees its slot place; pickup windows are not used by deliveries.
        self::assertSame(3, $this->getJson('/api/v1/public/pickup-windows?date=' . self::SAT)['windows'][0]['free']);
        self::assertSame('no_slots', $this->getJson('/api/v1/public/delivery-slots?date=2026-11-30')['reason']);
    }

    public function testMinimumIsCheckedOnTheGoodsTotal(): void
    {
        $below = $this->submitDelivery([], 99);
        self::assertSame(409, $below->getStatusCode());
        $error = $this->json($below)['error'];
        self::assertSame(['below_minimum', 500, 5], [$error['code'], $error['minOrderCzk'], $error['missingCzk']]);
        self::assertSame(0, $this->countRows('SELECT COUNT(*) FROM reservations'));

        $r = $this->reserveDelivery([], 100);
        self::assertSame([500, 'delivery'], [$r['totalCzk'], $r['fulfilment']]);
    }

    public function testFeeUntilFreeFrom(): void
    {
        $paid = $this->reserveDelivery([], 100);
        self::assertSame(['pending', 'pending', 99, 599], [$paid['delivery']['status'], $paid['delivery']['stage'], $paid['delivery']['feeCzk'], $paid['delivery']['payableCzk']]);
        self::assertSame(['start' => '09:00', 'end' => '10:00'], $paid['window'], 'the slot is the order time');
        self::assertSame('2026-11-27T13:00:00+01:00', $paid['delivery']['replyBy'], 'reply within 2 h of the request');

        $free = $this->reserveDelivery(['customer' => ['name' => 'Petr Malý', 'email' => 'petr@example.cz']], 200);
        self::assertSame([0, 1000], [$free['delivery']['feeCzk'], $free['delivery']['payableCzk']]);

        // «Zdarma od» empty = always the fee.
        $this->setSetting('delivery_free_from_czk', '');
        $always = $this->reserveDelivery(['date' => self::SUN, 'customer' => ['name' => 'Eva Bílá', 'email' => 'eva@example.cz']], 300);
        self::assertSame(99, $always['delivery']['feeCzk']);
    }

    public function testPauseUntilADateThenOnAgainTheDayAfter(): void
    {
        $this->setSetting('delivery_paused', '1');
        $this->setSetting('delivery_paused_until', self::SAT);
        $this->setSetting('delivery_paused_message', 'Auto je v servisu.');

        $d = $this->getJson('/api/v1/public/delivery')['delivery'];
        self::assertFalse($d['available']);
        self::assertSame(['active' => true, 'until' => self::SAT, 'resumesOn' => self::SUN, 'message' => 'Auto je v servisu.'], $d['paused']);
        self::assertSame('paused', $this->getJson('/api/v1/public/delivery-slots?date=' . self::SAT)['reason']);

        $paused = $this->submitDelivery();
        self::assertSame(409, $paused->getStatusCode());
        self::assertSame(['delivery_paused', 'Auto je v servisu.'], [$this->json($paused)['error']['code'], $this->json($paused)['error']['message']]);

        // Sunday is after «Do kdy»: delivery works again for it.
        self::assertTrue($this->getJson('/api/v1/public/delivery-slots?date=' . self::SUN)['available']);
        $this->reserveDelivery(['date' => self::SUN]);

        // The day after the pause, the website shows delivery as on without anyone saving.
        $this->setClockPrague('2026-11-29 08:00');
        self::assertTrue($this->getJson('/api/v1/public/delivery')['delivery']['available']);

        // «Do odvolání»: no end.
        $this->setSetting('delivery_paused_until', '');
        $d = $this->getJson('/api/v1/public/delivery')['delivery'];
        self::assertSame([true, null, null], [$d['paused']['active'], $d['paused']['until'], $d['paused']['resumesOn']]);
    }

    public function testDeliveryDeadlineAndOffSwitch(): void
    {
        // Friday 11:00 is after a 10:00-the-day-before deadline for Saturday.
        $this->setSetting('delivery_order_time', '10:00');
        self::assertSame('deadline_passed', $this->getJson('/api/v1/public/delivery-slots?date=' . self::SAT)['reason']);
        $late = $this->submitDelivery();
        self::assertSame([409, 'delivery_deadline_passed'], [$late->getStatusCode(), $this->json($late)['error']['code']]);
        // Two days before (Sunday's deadline is Saturday 10:00) is still fine.
        $this->reserveDelivery(['date' => self::SUN]);
        // Pickup for Saturday still works: the delivery deadline is its own.
        $this->reserve(['customer' => ['name' => 'Petr Malý', 'email' => 'petr@example.cz']]);

        // A 2-days-before rule moves Sunday's deadline to Friday 10:00, which has passed.
        $this->setSetting('delivery_order_days_before', '2');
        self::assertSame('deadline_passed', $this->getJson('/api/v1/public/delivery-slots?date=' . self::SUN)['reason']);

        $this->setSetting('delivery_enabled', '0');
        $off = $this->submitDelivery(['date' => self::SUN]);
        self::assertSame([409, 'delivery_unavailable'], [$off->getStatusCode(), $this->json($off)['error']['code']]);
        self::assertFalse($this->getJson('/api/v1/public/delivery')['delivery']['available']);
    }

    public function testAddressOutsideTheAreaAndBadInput(): void
    {
        $far = $this->submitDelivery(['delivery' => ['address' => ['street' => 'Plzeňská 1', 'city' => 'Praha 5', 'postcode' => '150 00']] + $this->deliveryBody()['delivery']]);
        self::assertSame(422, $far->getStatusCode());
        self::assertSame('out_of_area', $this->json($far)['error']['code']);
        self::assertArrayHasKey('delivery.address.postcode', $this->json($far)['error']['fields']);

        $bad = $this->submitDelivery(['delivery' => ['address' => ['street' => '', 'city' => 'P', 'postcode' => 'x'], 'note' => str_repeat('a', 301)]]);
        self::assertSame(422, $bad->getStatusCode());
        self::assertSame(['delivery.address.street', 'delivery.address.city', 'delivery.address.postcode', 'delivery.note', 'delivery.slotId'], array_keys($this->json($bad)['error']['fields']));

        $unknown = $this->submitDelivery(['fulfilment' => 'drone']);
        self::assertArrayHasKey('fulfilment', $this->json($unknown)['error']['fields']);
        // A slot of another weekday is not a slot of this day.
        $wrong = $this->submitDelivery(['delivery' => ['slotId' => $this->slotId(self::SUN)] + $this->deliveryBody()['delivery']]);
        self::assertSame(['delivery.slotId'], array_keys($this->json($wrong)['error']['fields']));
        self::assertSame(0, $this->countRows('SELECT COUNT(*) FROM reservations'));
    }

    public function testDeliveryReservationIsStoredWithItsRequestAndE02(): void
    {
        $r = $this->reserveDelivery();
        $id = $this->idOf($r['number']);
        $row = $this->row('SELECT fulfilment, window_id, window_start, status FROM reservations WHERE id = ?', [$id]);
        self::assertSame(['delivery', null, '09:00:00', 'new'], [$row['fulfilment'], $row['window_id'], $row['window_start'], $row['status']]);
        // Delivery cancel rule: 1 day before 12:00 (earlier than the pickup rule's 18:00).
        self::assertSame('2026-11-27T12:00:00+01:00', $r['cancelUntil']);
        $request = $this->row('SELECT street, postcode, distance_km, note, status, fee_czk FROM delivery_requests WHERE reservation_id = ?', [$id]);
        self::assertSame(['Lipová 12', '12000', '3.5', 'Zvonek Nováková, 2. patro', 'pending', 99], [$request['street'], $request['postcode'], $request['distance_km'], $request['note'], $request['status'], (int) $request['fee_czk']]);

        $mail = $this->outbox('E02')[0];
        self::assertStringContainsString('Žádost o doručení máme', (string) $mail['html_body']);
        self::assertStringContainsString('Lipová 12, 120', (string) $mail['text_body']);
        self::assertStringContainsString('Čeká na potvrzení prodejnou', (string) $mail['text_body']);
        self::assertStringContainsString("599\u{00A0}Kč", (string) $mail['text_body'], 'total with the fee');

        // Guest page and profile show the request; delivery orders are changed by phone.
        $guest = $this->getJson('/api/v1/public/reservations/' . $r['number'] . '?t=' . rawurlencode((string) $r['token']));
        self::assertSame('pending', $guest['reservation']['delivery']['stage']);
    }
}
