<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

/**
 * Website side of phase 6: rules + pause, «Kam vozíme» (PSČ + Obec, T-1176), 1-hour slots
 * with capacity (Q19) and the checks of a delivery reservation (minimum, fee, deadline, area).
 */
final class DeliveryRulesTest extends DeliveryTestCase
{
    public function testPublicRulesAndSettingsShowTheLiveValues(): void
    {
        $d = $this->getJson('/api/v1/public/delivery')['delivery'];
        self::assertTrue($d['enabled']);
        self::assertTrue($d['available']);
        self::assertSame([500, 99, 1000, 3, 30, 2], [$d['minOrderCzk'], $d['feeCzk'], $d['freeFromCzk'], $d['areaCount'], $d['windowMinutes'], $d['replyWithinHours']]);
        self::assertArrayNotHasKey('areaKm', $d);
        self::assertSame(['daysBefore' => 1, 'time' => '18:00'], $d['orderDeadline']);
        self::assertSame(['active' => false, 'until' => null, 'resumesOn' => null, 'message' => null], $d['paused']);
        self::assertSame([['id' => $this->areaId('11000'), 'postcode' => '11000', 'city' => 'Praha 1'], ['id' => $this->areaId('12000'), 'postcode' => '12000', 'city' => 'Praha 2'],
            ['id' => $this->areaId('15000'), 'postcode' => '15000', 'city' => 'Praha 5']], $d['area']);

        $settings = $this->getJson('/api/v1/public/settings');
        self::assertSame(500, $settings['delivery']['minOrderCzk']);
        self::assertTrue($settings['delivery']['available']);
        self::assertSame(3, $settings['delivery']['areaCount']);
        self::assertArrayNotHasKey('area', $settings['delivery']);
    }

    public function testAreaListIsSortedByTownThenPostcode(): void
    {
        $this->pdo->exec('DELETE FROM delivery_zones');
        $this->pdo->exec("INSERT INTO delivery_zones (postcode, city, created_at) VALUES ('11000', 'Praha 1', UTC_TIMESTAMP()),
            ('53701', 'Chrudim', UTC_TIMESTAMP()), ('50002', 'Hradec Králové', UTC_TIMESTAMP()), ('10000', 'Praha 1', UTC_TIMESTAMP()), ('60200', 'Brno-Veveří', UTC_TIMESTAMP())");
        $area = $this->getJson('/api/v1/public/delivery')['delivery']['area'];
        // Czech order: «Ch» comes after «H».
        self::assertSame(
            [['Brno-Veveří', '60200'], ['Hradec Králové', '50002'], ['Chrudim', '53701'], ['Praha 1', '10000'], ['Praha 1', '11000']],
            array_map(static fn(array $a): array => [$a['city'], $a['postcode']], $area)
        );
    }

    public function testAnEmptyAreaListSwitchesDeliveryOff(): void
    {
        $areaId = $this->areaId('12000');
        $this->pdo->exec('DELETE FROM delivery_zones');
        $d = $this->getJson('/api/v1/public/delivery')['delivery'];
        self::assertSame([true, false, 0, []], [$d['enabled'], $d['available'], $d['areaCount'], $d['area']]);
        self::assertFalse($this->getJson('/api/v1/public/settings')['delivery']['available']);

        $sent = $this->submitDelivery(['delivery' => ['areaId' => $areaId] + $this->deliveryBody()['delivery']]);
        self::assertSame([422, 'out_of_area'], [$sent->getStatusCode(), $this->json($sent)['error']['code']]);
        self::assertSame(['delivery.areaId' => 'Vyberte obec, kam máme pečivo přivézt.'], $this->json($sent)['error']['fields']);
        self::assertSame(0, $this->countRows('SELECT COUNT(*) FROM reservations'));
    }

    public function testDeliveryDaysFollowTheSlotsDeadlineAndCapacity(): void
    {
        // Fri 27 Nov 11:00, 7 days ahead; slots on Saturday and Sunday only.
        $this->pdo->exec('UPDATE delivery_slots SET capacity = 0 WHERE weekday = 7');
        $days = $this->getJson('/api/v1/public/delivery-days')['days'];
        self::assertSame(
            ['2026-11-28' => null, '2026-11-29' => 'full', '2026-11-30' => 'no_slots', '2026-12-01' => 'no_slots', '2026-12-02' => 'no_slots', '2026-12-03' => 'no_slots', '2026-12-04' => 'no_slots'],
            array_column($days, 'reason', 'date')
        );
        self::assertSame([true, false], [$days[0]['available'], $days[1]['available']]);
        // Same horizon as the pickup calendar, whose rows now say whether anything is left to sell.
        $pickup = $this->getJson('/api/v1/public/days')['days'];
        self::assertSame(array_column($pickup, 'date'), array_column($days, 'date'));
        self::assertFalse($pickup[0]['stockOut']);

        // After Friday 18:00 Saturday is too late; a pause closes every day.
        $this->setClockPrague('2026-11-27 18:30');
        self::assertSame('deadline_passed', $this->getJson('/api/v1/public/delivery-days')['days'][0]['reason']);
        $this->setSetting('delivery_paused', '1');
        self::assertSame(['paused'], array_values(array_unique(array_column($this->getJson('/api/v1/public/delivery-days')['days'], 'reason'))));
    }

    public function testTheOldAddressCheckIsGone(): void
    {
        self::assertSame(404, $this->request('POST', '/api/v1/public/delivery/check-address', ['street' => 'Lipová 1', 'city' => 'Praha', 'postcode' => '12000'])->getStatusCode());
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

    public function testAnAreaNotOnTheListAndBadInput(): void
    {
        // An area id that isn't on «Kam vozíme» (deleted meanwhile, or made up).
        $gone = $this->submitDelivery(['delivery' => ['areaId' => 999999] + $this->deliveryBody()['delivery']]);
        self::assertSame([422, 'out_of_area'], [$gone->getStatusCode(), $this->json($gone)['error']['code']]);
        self::assertSame(['delivery.areaId' => 'Vyberte obec, kam máme pečivo přivézt.'], $this->json($gone)['error']['fields']);
        self::assertCount(3, $this->json($gone)['error']['area'], 'the current list comes back');

        $bad = $this->submitDelivery(['delivery' => ['street' => ' ', 'houseNumber' => str_repeat('1', 21), 'note' => str_repeat('a', 301)]]);
        self::assertSame(422, $bad->getStatusCode());
        self::assertSame([
            'delivery.areaId' => 'Vyberte obec, kam máme pečivo přivézt.', 'delivery.street' => 'Doplňte ulici.',
            'delivery.houseNumber' => 'Číslo domu může mít nejvýš 20 znaků.', 'delivery.note' => 'Poznámka pro řidiče může mít nejvýš 300 znaků.',
            'delivery.slotId' => 'Vyberte čas doručení.',
        ], $this->json($bad)['error']['fields']);
        $noNumber = $this->submitDelivery(['delivery' => ['houseNumber' => ''] + $this->deliveryBody()['delivery']]);
        self::assertSame(['delivery.houseNumber' => 'Doplňte číslo domu.'], $this->json($noNumber)['error']['fields']);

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
        // PSČ and Obec come from the picked area, street + house number from the form.
        $request = $this->row('SELECT street, city, postcode, zone_id, distance_km, note, status, fee_czk FROM delivery_requests WHERE reservation_id = ?', [$id]);
        self::assertSame(
            ['Lipová 12', 'Praha 2', '12000', $this->areaId('12000'), null, 'Zvonek Nováková, 2. patro', 'pending', 99],
            [$request['street'], $request['city'], $request['postcode'], (int) $request['zone_id'], $request['distance_km'], $request['note'], $request['status'], (int) $request['fee_czk']]
        );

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
