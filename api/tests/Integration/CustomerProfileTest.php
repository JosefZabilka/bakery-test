<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Support\Database;

/** Profile: contact + address, own reservations (Q11), cancel, edit (Q7), reorder, favourites. */
final class CustomerProfileTest extends CustomerTestCase
{
    public function testProfileRoutesNeedASession(): void
    {
        foreach ([['GET', '/api/v1/me'], ['PATCH', '/api/v1/me'], ['GET', '/api/v1/me/reservations'], ['GET', '/api/v1/me/reservations/2401'],
            ['PATCH', '/api/v1/me/reservations/2401'], ['POST', '/api/v1/me/reservations/2401/cancel'], ['POST', '/api/v1/me/reservations/2401/reorder'],
            ['POST', '/api/v1/me/reservations/2401/validate'],
            ['GET', '/api/v1/me/favourites']] as [$method, $path]) {
            $response = $this->request($method, $path, $method === 'GET' ? null : []);
            self::assertSame(401, $response->getStatusCode(), "{$method} {$path}");
            self::assertSame('unauthenticated', $this->json($response)['error']['code']);
        }
        // A staff session is not a customer session.
        $this->login();
        self::assertSame(401, $this->request('GET', '/api/v1/me')->getStatusCode());
    }

    public function testEditContactAndAddress(): void
    {
        $this->registered();
        $response = $this->request('PATCH', '/api/v1/me', [
            'name' => '  Jana   Dvořáková ', 'phone' => '+420 777 000 111',
            'address' => ['street' => 'Lipová 12', 'city' => 'Praha', 'postcode' => '110 00', 'note' => 'zvonek Dvořák'],
            'email' => 'jina@example.cz',
        ]);
        self::assertSame(200, $response->getStatusCode(), (string) $response->getBody());
        $customer = $this->json($response)['customer'];
        self::assertSame('Jana Dvořáková', $customer['name']);
        self::assertSame('+420777000111', $customer['phone']);
        self::assertSame(self::EMAIL, $customer['email'], 'the login e-mail is not editable here');
        self::assertSame(['street' => 'Lipová 12', 'city' => 'Praha', 'postcode' => '110 00', 'note' => 'zvonek Dvořák'], $customer['address']);
        self::assertSame(1, $this->countRows("SELECT COUNT(*) FROM audit_log WHERE action = 'customer.profile_update' AND before_json IS NULL AND after_json IS NULL"));

        // Only the fields sent change; phone '' removes it, address null removes it.
        $customer = $this->json($this->request('PATCH', '/api/v1/me', ['phone' => '']))['customer'];
        self::assertNull($customer['phone']);
        self::assertSame('Jana Dvořáková', $customer['name']);
        self::assertNotNull($customer['address']);
        self::assertNull($this->json($this->request('PATCH', '/api/v1/me', ['address' => null]))['customer']['address']);
        self::assertSame(0, $this->countRows('SELECT COUNT(*) FROM customer_addresses'));

        $bad = $this->request('PATCH', '/api/v1/me', ['name' => 'J', 'phone' => 'abc', 'address' => ['street' => '', 'city' => 'P', 'postcode' => '1100']]);
        self::assertSame(422, $bad->getStatusCode());
        self::assertSame(['name', 'phone', 'address.street', 'address.city', 'address.postcode'], array_keys($this->json($bad)['error']['fields']));
        self::assertSame(422, $this->request('PATCH', '/api/v1/me', ['address' => 'Lipová'])->getStatusCode());
    }

    public function testListsOwnReservationsIncludingPhoneOrdersWithTheSameEmail(): void
    {
        // Past order (Thu 19 Nov), made as a guest before the account existed.
        $this->setClockPrague('2026-11-18 10:00');
        $past = $this->reserve(['date' => '2026-11-19', 'windowId' => $this->windowId('2026-11-19')]);
        $this->setClockPrague('2026-11-27 11:00');
        $guest = $this->reserve();
        // Phone order in the shop with the same e-mail (Q11) and someone else's order.
        $this->login();
        $phone = $this->request('POST', '/api/v1/admin/reservations', [
            'date' => '2026-11-29', 'windowId' => $this->windowId('2026-11-29'), 'items' => [['productId' => $this->hidden, 'qty' => 2]],
            'customer' => ['name' => 'Jana N.', 'email' => 'JANA@example.cz', 'phone' => '777 123 456'],
        ]);
        self::assertSame(201, $phone->getStatusCode(), (string) $phone->getBody());
        $phoneNumber = $this->json($phone)['reservation']['number'];
        $other = $this->reserve(['customer' => ['name' => 'Petr', 'email' => 'petr@example.cz']]);

        $this->newBrowser();
        $this->registered();
        $upcoming = $this->json($this->request('GET', '/api/v1/me/reservations?scope=upcoming'));
        self::assertSame([$guest['number'], $phoneNumber], array_column($upcoming['reservations'], 'number'));
        self::assertNull($upcoming['paging']);
        $first = $upcoming['reservations'][0];
        self::assertSame('allowed', $first['editState']);
        self::assertSame($first['cancelUntil'], $first['editUntil']);
        self::assertSame('web', $first['channel']);
        self::assertStringStartsWith('http://localhost:5180/o/' . $guest['number'] . '?t=', (string) $first['orderUrl']);
        self::assertSame('phone', $upcoming['reservations'][1]['channel']);
        // Card photos: one map for the list, only products that have a photo.
        self::assertSame([], $upcoming['photos']);
        $firstItem = $first['items'][0]['productId'];
        Database::run($this->pdo, "UPDATE products SET photo_path = 'mock/x.jpg', photo_variants = NULL WHERE id = ?", [$firstItem]);
        $photos = $this->json($this->request('GET', '/api/v1/me/reservations?scope=upcoming'))['photos'];
        self::assertSame([(string) $firstItem], array_map('strval', array_keys($photos)));
        self::assertStringEndsWith('mock/x.jpg', $photos[(string) $firstItem]);

        $pastList = $this->json($this->request('GET', '/api/v1/me/reservations?scope=past'));
        self::assertSame([$past['number']], array_column($pastList['reservations'], 'number'));
        self::assertSame(['page' => 1, 'perPage' => 10, 'total' => 1, 'hasMore' => false], $pastList['paging']);
        self::assertSame(422, $this->request('GET', '/api/v1/me/reservations?scope=all')->getStatusCode());

        self::assertSame(200, $this->request('GET', "/api/v1/me/reservations/{$guest['number']}")->getStatusCode());
        $foreign = $this->request('GET', "/api/v1/me/reservations/{$other['number']}");
        self::assertSame(404, $foreign->getStatusCode(), "someone else's order looks like an unknown one");
        self::assertSame(404, $this->request('GET', '/api/v1/me/reservations/99999')->getStatusCode());
    }

    public function testPastReservationsArePaged(): void
    {
        $this->registered();
        $this->setClockPrague('2026-11-18 10:00');
        foreach (['2026-11-19', '2026-11-20', '2026-11-21'] as $date) {
            $this->reserve(['date' => $date, 'windowId' => $this->windowId($date)]);
        }
        $this->setClockPrague('2026-11-27 11:00');
        $page = $this->json($this->request('GET', '/api/v1/me/reservations?scope=past&perPage=2'));
        self::assertSame(['2026-11-21', '2026-11-20'], array_column($page['reservations'], 'pickupDate'));
        self::assertTrue($page['paging']['hasMore']);
        $page2 = $this->json($this->request('GET', '/api/v1/me/reservations?scope=past&perPage=2&page=2'));
        self::assertSame(['2026-11-19'], array_column($page2['reservations'], 'pickupDate'));
        self::assertSame(['page' => 2, 'perPage' => 2, 'total' => 3, 'hasMore' => false], $page2['paging']);
    }

    public function testSignedInCheckoutIsFiledUnderTheAccount(): void
    {
        $this->registered();
        $r = $this->reserve(['customer' => ['name' => 'Jana', 'email' => 'jana.prace@example.cz']]);
        $list = $this->json($this->request('GET', '/api/v1/me/reservations'))['reservations'];
        self::assertSame([$r['number']], array_column($list, 'number'));
        self::assertSame(1, $this->countRows('SELECT COUNT(*) FROM customers'), 'no second customer for the other e-mail');
        // The E02 and the guest link still go to the address typed in.
        self::assertSame('jana.prace@example.cz', $this->outbox('E02')[0]['to_email']);
    }

    public function testCancelOwnReservationUntilTheDeadline(): void
    {
        $this->registered();
        $r = $this->reserve(['items' => [['productId' => $this->bread, 'qty' => 5]]]);
        $other = $this->reserveAsOther(['items' => [['productId' => $this->roll, 'qty' => 1]]]);
        self::assertSame(404, $this->request('POST', "/api/v1/me/reservations/{$other['number']}/cancel", [])->getStatusCode());

        $this->clock->advance('+6 hours 59 minutes 59 seconds'); // Fri 17:59:59 Prague
        $response = $this->request('POST', "/api/v1/me/reservations/{$r['number']}/cancel", []);
        self::assertSame(200, $response->getStatusCode(), (string) $response->getBody());
        $view = $this->json($response)['reservation'];
        self::assertSame('cancelled', $view['status']);
        self::assertSame('customer', $view['cancelSource']);
        self::assertFalse($this->json($response)['alreadyCancelled']);
        self::assertSame(5, $this->remaining($this->bread));
        self::assertCount(1, $this->outbox('E07b'));
        self::assertSame(1, $this->countRows("SELECT COUNT(*) FROM reservation_status_history WHERE action = 'cancel' AND actor = 'customer'"));

        $again = $this->request('POST', "/api/v1/me/reservations/{$r['number']}/cancel", []);
        self::assertSame(200, $again->getStatusCode());
        self::assertTrue($this->json($again)['alreadyCancelled']);
        self::assertCount(1, $this->outbox('E07b'));
    }

    public function testCancelAfterTheDeadlineIsRefused(): void
    {
        $this->registered();
        $r = $this->reserve();
        $this->setClockPrague('2026-11-27 18:00');
        $response = $this->request('POST', "/api/v1/me/reservations/{$r['number']}/cancel", []);
        self::assertSame(409, $response->getStatusCode());
        self::assertSame('deadline_passed', $this->json($response)['error']['code']);
        self::assertSame('deadline_passed', $this->json($response)['error']['reservation']['editState']);
        self::assertSame('new', Database::run($this->pdo, 'SELECT status FROM reservations')->fetchColumn());
    }

    public function testEditItemsAndWindowKeepsPricesAndSendsE07(): void
    {
        $this->registered();
        $r = $this->reserve(['items' => [['productId' => $this->bread, 'qty' => 2], ['productId' => $this->roll, 'qty' => 4]]]);
        // The bread got dearer since: the order keeps its price, new items take today's.
        Database::run($this->pdo, 'UPDATE products SET price_czk = 99 WHERE id = ?', [$this->bread]);

        $response = $this->request('PATCH', "/api/v1/me/reservations/{$r['number']}", [
            'windowId' => $this->windowId(self::SAT, '09:00'),
            'items' => [['productId' => $this->bread, 'qty' => 3], ['productId' => $this->vanocka, 'qty' => 1]],
            'note' => 'nakrájet',
        ]);
        self::assertSame(200, $response->getStatusCode(), (string) $response->getBody());
        $view = $this->json($response)['reservation'];
        self::assertTrue($this->json($response)['changed']);
        self::assertSame('09:00', $view['window']['start']);
        self::assertSame(3 * 89 + 129, $view['totalCzk']);
        self::assertSame(4, $view['pieces']);
        self::assertSame('nakrájet', $view['note']);
        self::assertSame('new', $view['status']);
        self::assertSame(2, $this->remaining($this->bread));

        $mail = $this->outbox('E07');
        self::assertCount(1, $mail);
        self::assertStringContainsString('Rohlík', (string) $mail[0]['text_body'], 'removed item is listed');
        self::assertSame(1, $this->countRows("SELECT COUNT(*) FROM reservation_status_history WHERE action = 'edit' AND actor = 'customer' AND staff_user_id IS NULL"));
        self::assertSame(1, $this->countRows("SELECT COUNT(*) FROM audit_log WHERE action = 'reservation.update_by_customer' AND staff_user_id IS NULL"));

        // Nothing changed: no history, no e-mail.
        $same = $this->request('PATCH', "/api/v1/me/reservations/{$r['number']}", ['note' => 'nakrájet']);
        self::assertFalse($this->json($same)['changed']);
        self::assertCount(1, $this->outbox('E07'));
        self::assertSame(1, $this->countRows("SELECT COUNT(*) FROM reservation_status_history WHERE action = 'edit'"));
    }

    public function testEditFollowsTheCheckoutConflictRules(): void
    {
        $this->registered();
        $r = $this->reserve(['items' => [['productId' => $this->bread, 'qty' => 2]]]);
        $url = "/api/v1/me/reservations/{$r['number']}";
        // Fill the 9–11 window (capacity 2) with other people's orders.
        foreach (['a', 'b'] as $who) {
            $this->reserveAsOther(['windowId' => $this->windowId(self::SAT, '09:00'), 'items' => [['productId' => $this->roll, 'qty' => 1]],
                'customer' => ['name' => 'Host ' . $who, 'email' => "{$who}@example.cz"]]);
        }
        $this->reserveAsOther(['items' => [['productId' => $this->bread, 'qty' => 2]]]);

        $tooMany = $this->request('PATCH', $url, ['items' => [['productId' => $this->bread, 'qty' => 4]]]);
        self::assertSame(409, $tooMany->getStatusCode());
        self::assertSame('stock_changed', $this->json($tooMany)['error']['code']);
        self::assertSame([['productId' => $this->bread, 'qty' => 3]], $this->json($tooMany)['error']['cart']['items'], 'own 2 + 1 left');

        $full = $this->request('PATCH', $url, ['windowId' => $this->windowId(self::SAT, '09:00')]);
        self::assertSame(409, $full->getStatusCode());
        self::assertSame('window_full', $this->json($full)['error']['code']);

        $hidden = $this->request('PATCH', $url, ['items' => [['productId' => $this->hidden, 'qty' => 1]]]);
        self::assertSame(409, $hidden->getStatusCode(), 'products off the web offer cannot be added');
        self::assertSame('stock_changed', $this->json($hidden)['error']['code']);

        self::assertSame(422, $this->request('PATCH', $url, ['items' => [], 'windowId' => 'x'])->getStatusCode());
        $closed = $this->request('PATCH', $url, ['date' => '2026-11-27']);
        self::assertSame(409, $closed->getStatusCode(), 'today is past the order cutoff');

        // Turning it into a large order (deadline Thu 18:00) is too late now.
        $large = $this->request('PATCH', $url, ['items' => [['productId' => $this->roll, 'qty' => 20]]]);
        self::assertSame(409, $large->getStatusCode());
        self::assertSame('edit_deadline_passed', $this->json($large)['error']['code']);

        // Moving the day is fine while that day is bookable.
        $sunday = $this->request('PATCH', $url, ['date' => '2026-11-29', 'windowId' => $this->windowId('2026-11-29')]);
        self::assertSame(200, $sunday->getStatusCode(), (string) $sunday->getBody());
        self::assertSame('2026-11-29', $this->json($sunday)['reservation']['pickupDate']);
        self::assertStringStartsWith('2026-11-28T18:00:00', (string) $this->json($sunday)['reservation']['editUntil']);
    }

    public function testEditCheckCountsTheOrdersOwnPiecesAndWindowPlaceAsFree(): void
    {
        $this->registered();
        $nine = $this->windowId(self::SAT, '09:00');
        $r = $this->reserve(['windowId' => $nine, 'items' => [['productId' => $this->bread, 'qty' => 2]]]);
        $this->reserveAsOther(['windowId' => $nine, 'items' => [['productId' => $this->roll, 'qty' => 1]]]);
        $this->reserveAsOther(['items' => [['productId' => $this->bread, 'qty' => 2]]]);
        $url = "/api/v1/me/reservations/{$r['number']}/validate";

        // The public check sees bread at 1 left and the 9–11 window full (own order counted).
        $public = $this->json($this->request('POST', '/api/v1/public/cart/validate', ['date' => self::SAT, 'items' => [['productId' => $this->bread, 'qty' => 2]], 'windowId' => $nine]));
        self::assertSame('reduced', $public['cart']['lines'][0]['issue']);

        $own = $this->request('POST', $url, ['date' => self::SAT, 'items' => [['productId' => $this->bread, 'qty' => 3]], 'windowId' => $nine]);
        self::assertSame(200, $own->getStatusCode(), (string) $own->getBody());
        $body = $this->json($own);
        self::assertNull($body['cart']['lines'][0]['issue'], 'own 2 + 1 left = 3');
        self::assertSame(3, $body['cart']['lines'][0]['remaining']);
        self::assertFalse($body['cart']['windowFull'], 'the order keeps its own window place');
        $window = array_values(array_filter($body['windows'], static fn(array $w): bool => $w['id'] === $nine))[0];
        self::assertSame('free', $window['state']);

        $more = $this->json($this->request('POST', $url, ['date' => self::SAT, 'items' => [['productId' => $this->bread, 'qty' => 5]]]));
        self::assertSame('reduced', $more['cart']['lines'][0]['issue']);
        self::assertSame([['productId' => $this->bread, 'qty' => 3]], $more['cart']['items']);

        // Products off the web offer can't be added; the order's own hidden items could (phone orders).
        $hidden = $this->json($this->request('POST', $url, ['date' => self::SAT, 'items' => [['productId' => $this->hidden, 'qty' => 1]]]));
        self::assertSame('unavailable', $hidden['cart']['lines'][0]['issue']);

        // Someone else's order is a 404; a picked-up one can't be edited.
        $other = $this->reserveAsOther(['items' => [['productId' => $this->roll, 'qty' => 1]]]);
        self::assertSame(404, $this->request('POST', "/api/v1/me/reservations/{$other['number']}/validate", ['date' => self::SAT, 'items' => []])->getStatusCode());
        Database::run($this->pdo, "UPDATE reservations SET status = 'picked_up' WHERE number = ?", [$r['number']]);
        $done = $this->request('POST', $url, ['date' => self::SAT, 'items' => [['productId' => $this->bread, 'qty' => 1]]]);
        self::assertSame(409, $done->getStatusCode());
        self::assertSame('not_editable', $this->json($done)['error']['code']);
    }

    public function testEditAfterTheDeadlineOrOfAPickedUpOrderIsRefused(): void
    {
        $this->registered();
        $r = $this->reserve();
        $this->setClockPrague('2026-11-27 18:00');
        $late = $this->request('PATCH', "/api/v1/me/reservations/{$r['number']}", ['items' => [['productId' => $this->roll, 'qty' => 1]]]);
        self::assertSame(409, $late->getStatusCode());
        self::assertSame('edit_deadline_passed', $this->json($late)['error']['code']);

        Database::run($this->pdo, "UPDATE reservations SET status = 'picked_up'");
        $done = $this->request('PATCH', "/api/v1/me/reservations/{$r['number']}", ['note' => 'x']);
        self::assertSame(409, $done->getStatusCode());
        self::assertSame('not_editable', $this->json($done)['error']['code']);
    }

    public function testPhoneOrderWithAHiddenProductStaysEditable(): void
    {
        $this->login();
        $phone = $this->request('POST', '/api/v1/admin/reservations', [
            'date' => self::SAT, 'windowId' => $this->windowId(self::SAT), 'items' => [['productId' => $this->hidden, 'qty' => 2]],
            'customer' => ['name' => 'Jana', 'email' => self::EMAIL],
        ]);
        $number = $this->json($phone)['reservation']['number'];
        $this->newBrowser();
        $this->registered();
        $response = $this->request('PATCH', "/api/v1/me/reservations/{$number}", ['items' => [['productId' => $this->hidden, 'qty' => 3]]]);
        self::assertSame(200, $response->getStatusCode(), (string) $response->getBody());
        self::assertSame(3, $this->json($response)['reservation']['pieces']);
    }

    public function testReorderReturnsACheckedCartForTheFirstBookableDay(): void
    {
        $this->registered();
        $this->setClockPrague('2026-11-18 10:00');
        $past = $this->reserve(['date' => '2026-11-20', 'windowId' => $this->windowId('2026-11-20'),
            'items' => [['productId' => $this->vanocka, 'qty' => 2], ['productId' => $this->bread, 'qty' => 6 - 1], ['productId' => $this->roll, 'qty' => 3]]]);
        $this->setClockPrague('2026-11-27 11:00');
        // Saturday: 4 of 5 breads taken by someone else; the roll is gone from the offer.
        $this->reserveAsOther(['items' => [['productId' => $this->bread, 'qty' => 4]]]);
        Database::run($this->pdo, 'UPDATE products SET visible_on_web = 0 WHERE id = ?', [$this->roll]);

        $response = $this->request('POST', "/api/v1/me/reservations/{$past['number']}/reorder", []);
        self::assertSame(200, $response->getStatusCode(), (string) $response->getBody());
        $data = $this->json($response);
        self::assertSame($past['number'], $data['fromNumber']);
        self::assertSame(self::SAT, $data['date']);
        $lines = array_column($data['cart']['lines'], null, 'productId');
        self::assertNull($lines[$this->vanocka]['issue']);
        self::assertSame(['reduced', 1], [$lines[$this->bread]['issue'], $lines[$this->bread]['qty']]);
        self::assertSame(['unavailable', 'Rohlík'], [$lines[$this->roll]['issue'], $lines[$this->roll]['name']]);
        self::assertSame([['productId' => $this->bread, 'qty' => 1], ['productId' => $this->vanocka, 'qty' => 2]], $data['cart']['items']);

        // Another day on request; nothing is saved.
        $sunday = $this->json($this->request('POST', "/api/v1/me/reservations/{$past['number']}/reorder", ['date' => '2026-11-29']));
        self::assertSame('not_baked', array_column($sunday['cart']['lines'], null, 'productId')[$this->vanocka]['issue']);
        self::assertSame(2, $this->countRows('SELECT COUNT(*) FROM reservations'));
    }

    public function testFavouritesAreTheMostOrderedWebProducts(): void
    {
        $this->registered();
        self::assertSame([], $this->json($this->request('GET', '/api/v1/me/favourites'))['products']);
        $this->reserve(['items' => [['productId' => $this->roll, 'qty' => 10], ['productId' => $this->bread, 'qty' => 1]]]);
        $this->reserve(['items' => [['productId' => $this->bread, 'qty' => 2], ['productId' => $this->vanocka, 'qty' => 3]], 'windowId' => $this->windowId(self::SAT, '09:00')]);
        $cancelled = $this->reserve(['items' => [['productId' => $this->vanocka, 'qty' => 5]]]);
        $this->request('POST', "/api/v1/me/reservations/{$cancelled['number']}/cancel", []);
        // Someone else's orders do not count.
        $this->reserveAsOther(['items' => [['productId' => $this->vanocka, 'qty' => 7]]]);

        $data = $this->json($this->request('GET', '/api/v1/me/favourites'));
        self::assertSame(self::SAT, $data['date']);
        self::assertCount(2, array_column($data['products'], 'availability'), 'product cards with availability');
        self::assertSame(['Rohlík', 'Kváskový chléb'], array_column($data['products'], 'name'));
        self::assertSame(['Rohlík', 'Kváskový chléb', 'Vánočka'], array_column($this->json($this->request('GET', '/api/v1/me/favourites?limit=8'))['products'], 'name'));
    }
}
