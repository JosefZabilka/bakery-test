<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Psr\Http\Message\ResponseInterface;

final class AdminReservationTest extends ShopTestCase
{
    public function testAdminRoutesNeedASessionAndThePermission(): void
    {
        foreach ([['GET', '/api/v1/admin/reservations'], ['GET', '/api/v1/admin/products'], ['GET', '/api/v1/admin/production'], ['GET', '/api/v1/admin/settings/pickup']] as [$method, $path]) {
            self::assertSame(401, $this->request($method, $path)->getStatusCode(), $path);
        }

        // Pekař: sees reservations and production, may not change reservations, products or pickup times.
        $this->createStaff('pekar@test.cz', 'heslo-pekare-1', 'pekar');
        $this->login('pekar@test.cz', 'heslo-pekare-1');
        self::assertSame(200, $this->request('GET', '/api/v1/admin/reservations')->getStatusCode());
        self::assertSame(200, $this->request('GET', '/api/v1/admin/production?date=' . self::SAT)->getStatusCode());
        self::assertSame(403, $this->phone()->getStatusCode());
        self::assertSame(403, $this->request('GET', '/api/v1/admin/products')->getStatusCode());
        self::assertSame(403, $this->request('PUT', '/api/v1/admin/settings/pickup', [])->getStatusCode());

        // Prodavač: manages reservations, not products, no production estimates.
        $this->cookies = [];
        $this->createStaff('prodavac@test.cz', 'heslo-prodavace-1', 'prodavac');
        $this->login('prodavac@test.cz', 'heslo-prodavace-1');
        self::assertSame(201, $this->phone()->getStatusCode());
        self::assertSame(403, $this->request('POST', '/api/v1/admin/products', ['name' => 'X'])->getStatusCode());
        self::assertSame(403, $this->request('PUT', '/api/v1/admin/production/' . self::SAT . '/estimates', ['items' => []])->getStatusCode());

        // A staff session's writes need its own CSRF token.
        $this->cookies['bakery_csrf'] = 'not-the-session-token';
        self::assertSame(403, $this->phone()->getStatusCode());
    }

    public function testPhoneReservationIsConfirmedMayOverbookTheWindowButNotTheStock(): void
    {
        $this->login();
        $this->reserve(['windowId' => $this->windowId(self::SAT, '09:00')]);
        $this->reserve(['windowId' => $this->windowId(self::SAT, '09:00'), 'customer' => ['name' => 'Petr', 'email' => 'p@example.cz']]);

        $full = $this->phone(['windowId' => $this->windowId(self::SAT, '09:00')]);
        self::assertSame(409, $full->getStatusCode());
        self::assertSame('window_full', $this->json($full)['error']['code']);

        $over = $this->phone(['windowId' => $this->windowId(self::SAT, '09:00'), 'allowWindowOverbook' => true]);
        self::assertSame(201, $over->getStatusCode(), (string) $over->getBody());
        $r = $this->json($over)['reservation'];
        self::assertSame('confirmed', $r['status']);
        self::assertSame('phone', $r['channel']);
        self::assertSame('+420777123456', $r['customer']['phone']);
        self::assertCount(2, $this->outbox('E02'), 'only the two web orders: the phone order has no e-mail');

        $stock = $this->phone(['items' => [['productId' => $this->bread, 'qty' => 3]], 'allowWindowOverbook' => true]);
        self::assertSame('stock_changed', $this->json($stock)['error']['code'], 'staff stops at remaining too');

        // Staff may book today (no cutoff) but not a closed or past day.
        self::assertSame(201, $this->phone(['date' => '2026-11-27', 'windowId' => $this->windowId('2026-11-27')])->getStatusCode());
        self::assertSame(422, $this->phone(['date' => '2026-11-26', 'windowId' => $this->windowId('2026-11-26')])->getStatusCode());
        self::assertSame(2, $this->countRows("SELECT COUNT(*) FROM audit_log WHERE action = 'reservation.create'"), 'phone orders are audited');
        self::assertSame(422, $this->phone(['customer' => ['name' => 'Bez kontaktu']])->getStatusCode());
    }

    public function testPhoneReservationWithEmailSendsE02AndLookupFindsTheCustomer(): void
    {
        $this->login();
        $this->phone(['customer' => ['name' => 'Eva Malá', 'phone' => '777 123 456', 'email' => 'eva@example.cz']]);
        self::assertCount(1, $this->outbox('E02'));

        $found = $this->json($this->request('GET', '/api/v1/admin/customers/lookup?phone=' . rawurlencode('+420 777 123 456')))['customers'];
        self::assertSame('Eva Malá', $found[0]['name']);
        self::assertSame(1, $found[0]['reservations']);
        self::assertSame([], $this->json($this->request('GET', '/api/v1/admin/customers/lookup?email=nikdo@example.cz'))['customers']);
    }

    public function testEditChecksStockWithoutCountingItselfAndSendsE07(): void
    {
        $r = $this->reserve(['items' => [['productId' => $this->bread, 'qty' => 3], ['productId' => $this->roll, 'qty' => 2]]]);
        $this->login();
        $id = $this->idOf($r['number']);

        $ok = $this->request('PATCH', "/api/v1/admin/reservations/{$id}", ['items' => [['productId' => $this->bread, 'qty' => 5]], 'note' => 'Upraveno telefonem']);
        self::assertSame(200, $ok->getStatusCode(), (string) $ok->getBody());
        $view = $this->json($ok)['reservation'];
        self::assertSame(445, $view['totalCzk']);
        self::assertSame('Upraveno telefonem', $view['note']);
        $mail = $this->outbox('E07');
        self::assertCount(1, $mail);
        self::assertStringContainsString('Rohlík (nebude)', (string) $mail[0]['text_body']);

        $tooMany = $this->request('PATCH', "/api/v1/admin/reservations/{$id}", ['items' => [['productId' => $this->bread, 'qty' => 6]]]);
        self::assertSame('stock_changed', $this->json($tooMany)['error']['code']);

        // A note-only edit sends nothing; moving to another day re-checks and e-mails.
        $this->request('PATCH', "/api/v1/admin/reservations/{$id}", ['note' => null]);
        self::assertCount(1, $this->outbox('E07'));
        $moved = $this->request('PATCH', "/api/v1/admin/reservations/{$id}", ['date' => '2026-11-29', 'windowId' => $this->windowId('2026-11-29')]);
        self::assertSame(200, $moved->getStatusCode());
        self::assertSame('2026-11-28T18:00:00+01:00', $this->json($moved)['reservation']['cancelUntil']);
        self::assertCount(2, $this->outbox('E07'));
        self::assertSame(3, $this->countRows("SELECT COUNT(*) FROM audit_log WHERE action = 'reservation.update' AND entity_id = '{$id}'"));
    }

    public function testConfirmHandOverAndUndo(): void
    {
        $id = $this->idOf($this->reserve()['number']);
        $this->login();

        self::assertSame('confirmed', $this->action($id, 'confirm')['status']);
        self::assertSame('confirmed', $this->action($id, 'confirm')['status'], 'a second tap changes nothing');
        self::assertSame('new', $this->action($id, 'undo')['status']);
        self::assertSame('picked_up', $this->action($id, 'hand-over')['status']);
        self::assertSame(409, $this->request('POST', "/api/v1/admin/reservations/{$id}/cancel")->getStatusCode());
        self::assertSame(409, $this->request('PATCH', "/api/v1/admin/reservations/{$id}", ['note' => 'x'])->getStatusCode());

        $this->clock->advance('+16 minutes');
        $late = $this->request('POST', "/api/v1/admin/reservations/{$id}/undo");
        self::assertSame('nothing_to_undo', $this->json($late)['error']['code']);

        $detail = $this->json($this->request('GET', "/api/v1/admin/reservations/{$id}"))['reservation'];
        self::assertSame(['create', 'confirm', 'undo', 'hand_over'], array_column($detail['history'], 'action'));
        self::assertSame('Test majitel', $detail['history'][1]['staffName']);
    }

    public function testCancelReturnsStockAndRestoreOnlyWhileItIsFree(): void
    {
        $id = $this->idOf($this->reserve(['items' => [['productId' => $this->bread, 'qty' => 5]]])['number']);
        $this->login();

        $cancelled = $this->json($this->request('POST', "/api/v1/admin/reservations/{$id}/cancel", ['reason' => 'Zákazník volal']))['reservation'];
        self::assertSame('cancelled', $cancelled['status']);
        self::assertSame('staff', $cancelled['cancelSource']);
        self::assertSame(5, $this->remaining($this->bread));
        self::assertStringContainsString('Důvod: Zákazník volal', (string) $this->outbox('E07b')[0]['text_body']);

        // Undo right after the cancel = restore.
        self::assertSame('new', $this->action($id, 'undo')['status']);
        self::assertSame(0, $this->remaining($this->bread));

        $this->action($id, 'cancel');
        $this->reserve(['items' => [['productId' => $this->bread, 'qty' => 1]], 'customer' => ['name' => 'Jiný', 'email' => 'jiny@example.cz']]);
        $blocked = $this->request('POST', "/api/v1/admin/reservations/{$id}/restore");
        self::assertSame(409, $blocked->getStatusCode());
        self::assertSame('stock_unavailable', $this->json($blocked)['error']['code']);
    }

    public function testCustomerCancelShowsInAdminDetail(): void
    {
        $r = $this->reserve();
        $this->request('POST', "/api/v1/public/reservations/{$r['number']}/cancel", ['t' => $r['token']]);
        $this->login();
        $detail = $this->json($this->request('GET', '/api/v1/admin/reservations/' . $this->idOf($r['number'])))['reservation'];
        self::assertSame('customer', $detail['cancelSource']);
        self::assertSame('customer', end($detail['history'])['actor']);
        self::assertSame('2026-11-27T18:00:00+01:00', $detail['cancelUntil']);
        self::assertNotNull($detail['cancelledAt']);
    }

    public function testListByDayWeekStatusAndSearch(): void
    {
        $this->reserve(['customer' => ['name' => 'Jana Nováková', 'email' => 'jana@example.cz', 'phone' => '601 234 567']]);
        $this->reserve(['date' => '2026-11-30', 'customer' => ['name' => 'Petr Dvořák', 'email' => 'petr@example.cz']]);
        $this->login();

        $day = $this->json($this->request('GET', '/api/v1/admin/reservations?date=' . self::SAT));
        self::assertCount(1, $day['reservations']);
        self::assertCount(2, $day['windows']);
        self::assertSame(1, $day['counts']['new']);
        $week = $this->json($this->request('GET', '/api/v1/admin/reservations?date=' . self::SAT . '&range=week'));
        self::assertCount(2, $week['reservations']);
        self::assertSame('2026-12-04', $week['to']);
        self::assertCount(1, $this->json($this->request('GET', '/api/v1/admin/reservations?date=' . self::SAT . '&range=week&q=' . rawurlencode('dvořák')))['reservations']);
        self::assertCount(1, $this->json($this->request('GET', '/api/v1/admin/reservations?date=' . self::SAT . '&range=week&q=234567'))['reservations']);
        self::assertCount(1, $this->json($this->request('GET', '/api/v1/admin/reservations?date=' . self::SAT . '&range=week&q=2402'))['reservations']);
        self::assertCount(0, $this->json($this->request('GET', '/api/v1/admin/reservations?date=' . self::SAT . '&range=week&q=%25'))['reservations']);
        self::assertCount(0, $this->json($this->request('GET', '/api/v1/admin/reservations?date=' . self::SAT . '&range=week&status=cancelled'))['reservations']);
        self::assertSame(422, $this->request('GET', '/api/v1/admin/reservations?status=x')->getStatusCode());
    }

    /** @param array<string, mixed> $override */
    private function phone(array $override = []): ResponseInterface
    {
        return $this->request('POST', '/api/v1/admin/reservations', $override + [
            'date' => self::SAT,
            'windowId' => $this->windowId(self::SAT),
            'items' => [['productId' => $this->bread, 'qty' => 1]],
            'customer' => ['name' => 'Karel Telefon', 'phone' => '777 123 456'],
        ]);
    }

    /** @return array<string, mixed> */
    private function action(int $id, string $action): array
    {
        $response = $this->request('POST', "/api/v1/admin/reservations/{$id}/{$action}");
        self::assertSame(200, $response->getStatusCode(), (string) $response->getBody());

        return $this->json($response)['reservation'];
    }

    private function idOf(int $number): int
    {
        return $this->countRows("SELECT id FROM reservations WHERE number = {$number}");
    }
}
