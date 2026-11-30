<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

/**
 * Staff side of phase 6: Žádost o doručení (D06) accept / decline («jen osobně») / Na cestě /
 * Doručeno with E03, E07, E05 and E08, the delivery tag in lists, and the «Doručení» settings
 * (D11–D19) with their validation and permissions.
 */
final class DeliveryAdminTest extends DeliveryTestCase
{
    public function testAcceptConfirmsTheOrderAndSendsE03(): void
    {
        $r = $this->reserveDelivery();
        $id = $this->idOf($r['number']);
        $this->loginOwner();

        $pending = $this->getJson('/api/v1/admin/delivery-requests');
        self::assertSame([1, 0, 0], array_values($pending['counts']));
        // New requests have no distance (T-1176); older ones keep theirs.
        self::assertSame([$r['number'], 'Lipová 12', null, 599, false], [
            $pending['requests'][0]['number'], $pending['requests'][0]['address']['street'], $pending['requests'][0]['distanceKm'],
            $pending['requests'][0]['payableCzk'], $pending['requests'][0]['overdue'],
        ]);
        $detail = $this->getJson("/api/v1/admin/reservations/{$id}")['reservation'];
        self::assertSame(['accept' => true, 'decline' => true, 'dispatch' => false, 'delivered' => false], $detail['delivery']['actions']);
        self::assertNull($detail['window']['id']);

        $after = $this->send('POST', "/api/v1/admin/reservations/{$id}/delivery/accept", null, 200)['reservation'];
        self::assertSame(['confirmed', 'accepted', 'accepted'], [$after['status'], $after['delivery']['status'], $after['delivery']['stage']]);
        self::assertNotNull($after['delivery']['decidedBy']);
        self::assertSame('delivery_accept', $after['history'][count($after['history']) - 1]['action']);
        $e03 = $this->outbox('E03');
        self::assertCount(1, $e03);
        self::assertSame("Doručení potvrzeno – objednávka č.\u{00A0}{$r['number']} přijede v\u{00A0}sobotu", $e03[0]['subject']);
        self::assertStringContainsString('Zrušit objednávku', (string) $e03[0]['html_body']);
        self::assertStringContainsString('Lipová 12', (string) $e03[0]['text_body']);

        // A repeated tap changes nothing; the request left the pending list.
        $this->send('POST', "/api/v1/admin/reservations/{$id}/delivery/accept", null, 200);
        self::assertCount(1, $this->outbox('E03'));
        self::assertSame(0, $this->getJson('/api/v1/admin/delivery-requests')['counts']['pending']);
        self::assertSame(1, $this->countRows("SELECT COUNT(*) FROM audit_log WHERE action = 'delivery.accept'"));
    }

    public function testE03CanBeSwitchedOff(): void
    {
        $id = $this->idOf($this->reserveDelivery()['number']);
        $this->setSetting('email_e03_enabled', '0');
        $this->loginOwner();
        $this->send('POST', "/api/v1/admin/reservations/{$id}/delivery/accept", null, 200);
        self::assertSame([], $this->outbox('E03'));
    }

    public function testDeclineKeepsTheOrderForPickupAndSendsE07(): void
    {
        $r = $this->reserveDelivery();
        $id = $this->idOf($r['number']);
        $this->loginOwner();

        $after = $this->send('POST', "/api/v1/admin/reservations/{$id}/delivery/decline", ['reason' => 'Řidič je nemocný.'], 200)['reservation'];
        // Slot 9–10 falls into the 9–11 pickup window.
        self::assertSame(['pickup', 'confirmed', '09:00', '11:00'], [$after['fulfilment'], $after['status'], $after['window']['start'], $after['window']['end']]);
        self::assertSame($this->windowId(self::SAT, '09:00'), $after['window']['id']);
        self::assertSame(['declined', 'Řidič je nemocný.'], [$after['delivery']['status'], $after['delivery']['declineReason']]);
        self::assertSame('2026-11-27T18:00:00+01:00', $after['cancelUntil'], 'pickup cancel rule again');
        $e07 = $this->outbox('E07');
        self::assertCount(1, $e07);
        self::assertStringContainsString('Doručení tentokrát nezvládneme', (string) $e07[0]['html_body']);
        self::assertStringContainsString('Důvod: Řidič je nemocný.', (string) $e07[0]['text_body']);
        self::assertStringContainsString('Kde: Pekárna U Lípy', (string) $e07[0]['text_body']);
        self::assertStringNotContainsString('- Doprava', (string) $e07[0]['text_body'], 'no fee line any more');

        // The pickup window now counts the order; the slot place is free again.
        self::assertSame(1, $this->getJson('/api/v1/public/pickup-windows?date=' . self::SAT)['windows'][1]['free']);
        self::assertSame(2, $this->getJson('/api/v1/public/delivery-slots?date=' . self::SAT)['slots'][0]['free']);
        $this->send('POST', "/api/v1/admin/reservations/{$id}/delivery/accept", null, 409);
        // A chosen window wins; unknown windows are refused.
        $other = $this->idOf($this->reserveDelivery(['customer' => ['name' => 'Petr Malý', 'email' => 'petr@example.cz']])['number']);
        $this->send('POST', "/api/v1/admin/reservations/{$other}/delivery/decline", ['windowId' => 999], 422);
        $chosen = $this->send('POST', "/api/v1/admin/reservations/{$other}/delivery/decline", ['windowId' => $this->windowId(self::SAT, '07:00')], 200)['reservation'];
        self::assertSame('07:00', $chosen['window']['start']);
    }

    public function testDispatchOnTheDaySendsE05WithTheArrivalWindow(): void
    {
        $r = $this->reserveDelivery();
        $id = $this->idOf($r['number']);
        $this->loginOwner();
        $this->send('POST', "/api/v1/admin/reservations/{$id}/delivery/dispatch", null, 409); // not accepted yet
        $this->send('POST', "/api/v1/admin/reservations/{$id}/delivery/accept", null, 200);
        self::assertSame('not_delivery_day', $this->send('POST', "/api/v1/admin/reservations/{$id}/delivery/dispatch", null, 409)['error']['code']);

        $this->setClockPrague('2026-11-28 09:12');
        $this->loginOwner();
        $after = $this->send('POST', "/api/v1/admin/reservations/{$id}/delivery/dispatch", [], 200)['reservation'];
        self::assertSame('on_the_way', $after['delivery']['stage']);
        self::assertSame(['from' => '2026-11-28T09:15:00+01:00', 'to' => '2026-11-28T09:45:00+01:00'], $after['delivery']['eta'], 'now rounded up to 5 min + 30 min window');
        $e05 = $this->outbox('E05');
        self::assertCount(1, $e05);
        self::assertSame("Objednávka č.\u{00A0}{$r['number']} je na cestě – dorazí mezi 9:15 a\u{00A0}9:45", $e05[0]['subject']);
        self::assertStringContainsString("599\u{00A0}Kč", (string) $e05[0]['text_body']);

        // Repeated tap: nothing; a new time: updated and told again.
        $this->send('POST', "/api/v1/admin/reservations/{$id}/delivery/dispatch", null, 200);
        self::assertCount(1, $this->outbox('E05'));
        $later = $this->send('POST', "/api/v1/admin/reservations/{$id}/delivery/dispatch", ['etaFrom' => '09:40'], 200)['reservation'];
        self::assertSame('2026-11-28T10:10:00+01:00', $later['delivery']['eta']['to']);
        self::assertCount(2, $this->outbox('E05'));
        $this->send('POST', "/api/v1/admin/reservations/{$id}/delivery/dispatch", ['etaFrom' => '9:40'], 422);
        // On the way it can't be declined any more.
        self::assertSame('delivery_on_the_way', $this->send('POST', "/api/v1/admin/reservations/{$id}/delivery/decline", null, 409)['error']['code']);
    }

    public function testDeliveredHandsOverAndE08IsHeldForTheUndo(): void
    {
        $r = $this->reserveDelivery();
        $id = $this->idOf($r['number']);
        $this->setClockPrague('2026-11-28 09:30');
        $this->loginOwner();
        $this->send('POST', "/api/v1/admin/reservations/{$id}/delivery/delivered", null, 409); // not accepted
        $this->send('POST', "/api/v1/admin/reservations/{$id}/delivery/accept", null, 200);
        $after = $this->send('POST', "/api/v1/admin/reservations/{$id}/delivery/delivered", null, 200)['reservation'];
        self::assertSame(['picked_up', 'delivered'], [$after['status'], $after['delivery']['stage']]);
        $e08 = $this->outbox('E08');
        self::assertCount(1, $e08);
        self::assertStringContainsString('jsme vám doručili', (string) $e08[0]['text_body']);
        self::assertSame('2026-11-28 08:45:00', $e08[0]['next_attempt_at'], 'held 15 minutes');

        $undone = $this->send('POST', "/api/v1/admin/reservations/{$id}/undo", null, 200)['reservation'];
        self::assertSame(['confirmed', 'accepted'], [$undone['status'], $undone['delivery']['stage']]);
        self::assertSame('cancelled', $this->outbox('E08')[0]['status']);
    }

    public function testListAndWorkshopShowTheDeliveryTag(): void
    {
        $r = $this->reserveDelivery();
        $this->reserve(['customer' => ['name' => 'Petr Malý', 'email' => 'petr@example.cz']]);
        $this->loginOwner();
        $rows = $this->getJson('/api/v1/admin/reservations?date=' . self::SAT)['reservations'];
        $byNumber = array_column($rows, null, 'number');
        self::assertSame(['delivery', 'pending', '09:00'], [$byNumber[$r['number']]['fulfilment'], $byNumber[$r['number']]['delivery']['stage'], $byNumber[$r['number']]['delivery']['slot']['start']]);
        $pickup = array_values(array_filter($rows, static fn(array $row): bool => $row['number'] !== $r['number']))[0];
        self::assertSame(['pickup', null], [$pickup['fulfilment'], $pickup['delivery']]);

        $this->setClockPrague('2026-11-28 08:00');
        $this->signInDeviceWithPin();
        $orders = $this->getJson('/api/v1/workshop/orders')['orders'];
        $tags = array_column($orders, 'delivery', 'number');
        self::assertSame('pending', $tags[$r['number']]['stage']);
        self::assertArrayNotHasKey('address', $tags[$r['number']], 'no address on the shared device');
    }

    public function testDeliveryOrderEditsAndPermissions(): void
    {
        $r = $this->reserveDelivery([], 199);  // 995 Kč: fee 99
        $id = $this->idOf($r['number']);
        $this->loginOwner();
        self::assertArrayHasKey('date', $this->send('PATCH', "/api/v1/admin/reservations/{$id}", ['date' => self::SUN], 422)['error']['fields']);
        $this->send('PATCH', "/api/v1/admin/reservations/{$id}", ['items' => [['productId' => $this->roll, 'qty' => 200]]], 200);
        self::assertSame(0, (int) $this->value('SELECT fee_czk FROM delivery_requests WHERE reservation_id = ?', [$id]), 'free from 1 000 Kč');
        self::assertNull($this->value('SELECT window_id FROM reservations WHERE id = ?', [$id]));

        // Prodavač accepts requests but can't change the delivery settings.
        $this->loginAs('prodavac');
        $this->getJson('/api/v1/admin/settings/delivery', 403);
        $this->send('POST', "/api/v1/admin/reservations/{$id}/delivery/accept", null, 200);
        $this->newBrowser();
        $this->request('GET', '/api/v1/csrf');
        self::assertSame(401, $this->request('POST', "/api/v1/admin/reservations/{$id}/delivery/accept")->getStatusCode());
    }

    public function testSettingsReadSaveAndValidate(): void
    {
        $this->reserveDelivery();
        $this->loginOwner();
        $s = $this->getJson('/api/v1/admin/settings/delivery');
        self::assertSame([true, 500, 1000, 1], [$s['settings']['enabled'], $s['settings']['minOrderCzk'], $s['settings']['freeFromCzk'], $s['pendingRequests']]);
        self::assertCount(3, $s['slots']);
        self::assertSame(
            [['postcode' => '11000', 'city' => 'Praha 1'], ['postcode' => '12000', 'city' => 'Praha 2'], ['postcode' => '15000', 'city' => 'Praha 5']],
            array_map(static fn(array $z): array => ['postcode' => $z['postcode'], 'city' => $z['city']], $s['zones'])
        );
        self::assertArrayNotHasKey('areaKm', $s['options']);
        self::assertArrayNotHasKey('areaKm', $s['settings']);

        $errors = $this->send('PUT', '/api/v1/admin/settings/delivery', [
            'minOrderCzk' => 25000, 'windowMinutes' => 300, 'pausedMessage' => str_repeat('x', 161),
            'orderDeadline' => ['daysBefore' => 1, 'time' => '25:00'], 'replyWithinHours' => 0,
        ], 422)['error']['fields'];
        self::assertSame(['minOrderCzk', 'orderDeadline.time', 'windowMinutes', 'replyWithinHours', 'pausedMessage'], array_keys($errors));
        // «Zdarma od» must stay above the minimum (merged with the stored value).
        self::assertArrayHasKey('freeFromCzk', $this->send('PUT', '/api/v1/admin/settings/delivery', ['minOrderCzk' => 1000], 422)['error']['fields']);
        // D17: «Do kdy» in the past.
        self::assertArrayHasKey('pausedUntil', $this->send('PUT', '/api/v1/admin/settings/delivery', ['paused' => true, 'pausedUntil' => '2026-11-26'], 422)['error']['fields']);

        $saved = $this->send('PUT', '/api/v1/admin/settings/delivery', [
            'minOrderCzk' => 1500, 'feeCzk' => 79, 'freeFromCzk' => null, 'windowMinutes' => 60,
            'paused' => true, 'pausedUntil' => '2026-11-30', 'pausedMessage' => '  Auto je   v servisu. ',
        ], 200);
        self::assertSame([1500, 79, null, 60, true, '2026-11-30', 'Auto je v servisu.'], [
            $saved['settings']['minOrderCzk'], $saved['settings']['feeCzk'], $saved['settings']['freeFromCzk'],
            $saved['settings']['windowMinutes'], $saved['settings']['paused'], $saved['settings']['pausedUntil'], $saved['settings']['pausedMessage'],
        ]);
        // Paused through Mon 30. 11.: the test shop delivers only on Sat/Sun, so it is on again on Sat 5. 12.
        self::assertSame([true, '2026-12-05', 1], [$saved['pausedActive'], $saved['resumesOn'], $saved['pendingRequests']]);
        self::assertNotNull($saved['savedAt']);
        // The pause toast's «Vrátit» sends only the pause back.
        $undo = $this->send('PUT', '/api/v1/admin/settings/delivery', ['paused' => false], 200);
        self::assertSame([false, 1500], [$undo['pausedActive'], $undo['settings']['minOrderCzk']]);
        self::assertSame(2, $this->countRows("SELECT COUNT(*) FROM audit_log WHERE action = 'settings.delivery'"));
    }

    public function testWeekStatsAndTheRestartDayIsARealDeliveryDay(): void
    {
        $accepted = $this->idOf($this->reserveDelivery()['number']);
        $declined = $this->idOf($this->reserveDelivery(['customer' => ['name' => 'Eva Bílá', 'email' => 'eva@example.cz'], 'delivery' => [
            'areaId' => $this->areaId('12000'), 'street' => 'Lipová', 'houseNumber' => '3', 'slotId' => $this->slotId(self::SAT, '10:00'),
        ]])['number']);
        $this->reserveDelivery(['date' => self::SUN, 'customer' => ['name' => 'Petr Malý', 'email' => 'petr@example.cz']]);
        $this->loginOwner();
        $this->send('POST', "/api/v1/admin/reservations/{$accepted}/delivery/accept", null, 200);
        $this->send('POST', "/api/v1/admin/reservations/{$declined}/delivery/decline", ['reason' => 'Mimo oblast'], 200);

        // D11 «Tento týden»: delivery days Mon 23. – Sun 29. 11.
        $week = $this->getJson('/api/v1/admin/settings/delivery')['week'];
        self::assertSame(['from' => '2026-11-23', 'to' => '2026-11-29', 'requests' => 3, 'pending' => 1, 'accepted' => 1, 'declined' => 1, 'topDeclineReason' => 'Mimo oblast'], $week);

        // Paused through Sunday: Monday to Friday have no slots, so «Znovu vozíme od» is Saturday 5. 12.
        $saved = $this->send('PUT', '/api/v1/admin/settings/delivery', ['paused' => true, 'pausedUntil' => self::SUN], 200);
        self::assertSame('2026-12-05', $saved['resumesOn']);
        self::assertSame('2026-12-05', $this->getJson('/api/v1/public/delivery')['delivery']['paused']['resumesOn']);
        self::assertSame('2026-12-05', $this->getJson('/api/v1/public/settings')['delivery']['paused']['resumesOn']);
        // A closed Saturday moves it to Sunday 6. 12.
        $this->pdo->exec("INSERT INTO closed_days (date, note) VALUES ('2026-12-05', 'Inventura')");
        self::assertSame('2026-12-06', $this->getJson('/api/v1/admin/settings/delivery')['resumesOn']);
    }

    public function testSlotsAndZonesAreSavedAsLists(): void
    {
        $this->loginOwner();
        $s = $this->getJson('/api/v1/admin/settings/delivery');
        $keep = $s['slots'][0];
        $overlap = $this->send('PUT', '/api/v1/admin/settings/delivery', ['slots' => [
            ['weekday' => 6, 'start' => '09:00', 'end' => '10:00', 'capacity' => 2],
            ['weekday' => 6, 'start' => '09:30', 'end' => '10:30', 'capacity' => 2],
        ]], 422);
        self::assertArrayHasKey('slots.1', $overlap['error']['fields']);

        $saved = $this->send('PUT', '/api/v1/admin/settings/delivery', [
            'slots' => [['id' => $keep['id'], 'weekday' => 6, 'start' => '09:00', 'end' => '10:00', 'capacity' => 4], ['weekday' => 5, 'start' => '14:00', 'end' => '15:00', 'capacity' => 1]],
            // Old clients may still send street/distanceKm: ignored.
            'zones' => [['id' => $s['zones'][1]['id'], 'postcode' => '120 00', 'city' => ' Praha  2 – Vinohrady ', 'street' => 'Lipová', 'distanceKm' => 3], ['postcode' => '61600', 'city' => 'Brno-Žabovřesky']],
        ], 200);
        self::assertSame([[$keep['id'], 4], [null, 1]], array_map(static fn(array $x): array => [$x['id'] === $keep['id'] ? $x['id'] : null, $x['capacity']], array_reverse($saved['slots'])));
        self::assertSame(2, $this->countRows('SELECT COUNT(*) FROM delivery_slots WHERE deleted_at IS NOT NULL'), 'removed slots are soft-deleted');
        self::assertSame(
            [[$s['zones'][1]['id'], '12000', 'Praha 2 – Vinohrady'], [null, '61600', 'Brno-Žabovřesky']],
            array_map(static fn(array $z): array => [$z['id'] === $s['zones'][1]['id'] ? $z['id'] : null, $z['postcode'], $z['city']], $saved['zones'])
        );
        self::assertSame(['id', 'postcode', 'city'], array_keys($saved['zones'][0]));
        self::assertSame(2, $this->countRows('SELECT COUNT(*) FROM delivery_zones'), 'rows left out are deleted');

        // Same PSČ + Obec ignoring case and diacritics: refused on the later row; PSČ needs 5 digits; Obec is required.
        $errors = $this->send('PUT', '/api/v1/admin/settings/delivery', ['zones' => [
            ['postcode' => '61600', 'city' => 'Brno-Žabovřesky'], ['postcode' => '616 00', 'city' => 'brno-zabovresky'],
            ['postcode' => '6160', 'city' => 'Brno'], ['postcode' => '60200', 'city' => '  '], ['postcode' => '60200', 'city' => str_repeat('x', 81)],
        ]], 422)['error']['fields'];
        self::assertSame([
            'zones.1.city' => 'Tuhle obec s PSČ už máte.', 'zones.2.postcode' => 'PSČ má 5 číslic.', 'zones.3.city' => 'Doplňte obec.',
            'zones.4.city' => 'Obec může mít nejvýš 80 znaků.',
        ], $errors);
        // The same town with another PSČ is another row.
        $twice = $this->send('PUT', '/api/v1/admin/settings/delivery', ['zones' => [['postcode' => '61600', 'city' => 'Brno'], ['postcode' => '60200', 'city' => 'Brno']]], 200);
        self::assertCount(2, $twice['zones']);
        // An empty list is allowed (the website then offers pickup only).
        self::assertSame([], $this->send('PUT', '/api/v1/admin/settings/delivery', ['zones' => []], 200)['zones']);
    }

    public function testCustomerCannotEditADeliveryOrderButCanCancelIt(): void
    {
        $this->registered();
        $this->customerLogin();
        $r = $this->reserveDelivery(['customer' => ['name' => 'Jana Nováková', 'email' => self::EMAIL]]);
        $me = $this->getJson('/api/v1/me/reservations/' . $r['number'])['reservation'];
        self::assertSame(['disabled', 'pending'], [$me['editState'], $me['delivery']['stage']]);
        self::assertSame('not_editable', $this->send('PATCH', '/api/v1/me/reservations/' . $r['number'], ['note' => 'x'], 409)['error']['code']);
        $this->send('POST', '/api/v1/me/reservations/' . $r['number'] . '/cancel', [], 200);
        self::assertSame(2, $this->getJson('/api/v1/public/delivery-slots?date=' . self::SAT)['slots'][0]['free']);
    }

    private function signInDeviceWithPin(): void
    {
        $this->loginOwner();
        $this->send('PUT', '/api/v1/admin/workshop/pin', ['pin' => '2580'], 200);
        $this->newBrowser();
        $this->request('GET', '/api/v1/workshop/auth/session');
        self::assertSame(200, $this->request('POST', '/api/v1/workshop/auth/pin', ['pin' => '2580'])->getStatusCode());
    }
}
