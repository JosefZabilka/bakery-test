<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

/**
 * Website side of phase 6 (6c): what the customer pages read after the staff decide, the profile
 * address filled by the first delivery, and the area wording («od pekárny», copy fix 9).
 */
final class DeliveryWebTest extends DeliveryTestCase
{
    public function testADeclinedRequestStaysVisibleOnTheCustomersPages(): void
    {
        $r = $this->reserveDelivery();
        self::assertSame(['delivery', 'pending'], [$r['fulfilment'], $r['delivery']['stage']]);
        $id = $this->idOf($r['number']);
        $this->loginOwner();
        $this->send('POST', "/api/v1/admin/reservations/{$id}/delivery/decline", ['reason' => 'Řidič je nemocný.'], 200);

        $view = $this->getJson('/api/v1/public/reservations/' . $r['number'] . '?t=' . rawurlencode((string) $r['token']))['reservation'];
        // «Jen k vyzvednutí» (t1069 05 §2): pickup again, the request still there with stage declined.
        self::assertSame('pickup', $view['fulfilment']);
        self::assertSame(['declined', 'declined'], [$view['delivery']['status'], $view['delivery']['stage']]);
        self::assertSame(['09:00', '11:00'], [$view['window']['start'], $view['window']['end']]);
        self::assertArrayNotHasKey('declineReason', $view['delivery'], 'staff-only fields stay out of the customer view');

        // A plain pickup order still has no delivery block.
        $pickup = $this->reserveAsOther();
        self::assertNull($pickup['delivery'] ?? null);
    }

    public function testTheFirstDeliveryFillsAnEmptyProfileAddressOnly(): void
    {
        $this->registered();
        self::assertNull($this->getJson('/api/v1/me')['customer']['address']);

        $this->reserveDelivery();
        $me = $this->getJson('/api/v1/me')['customer'];
        self::assertIsArray($me['address']);
        $address = $me['address'];
        self::assertSame(['Lipová 12', 'Praha 2', '120 00', 'Zvonek Nováková, 2. patro'], [$address['street'], $address['city'], $address['postcode'], $address['note']]);

        // A later delivery elsewhere does not overwrite the saved address.
        $this->reserveDelivery(['delivery' => [
            'address' => ['street' => 'Národní 1', 'city' => 'Praha 1', 'postcode' => '110 00'],
            'slotId' => $this->slotId(self::SAT, '10:00'),
        ]]);
        self::assertSame('Lipová 12', $this->getJson('/api/v1/me')['customer']['address']['street']);
        self::assertSame(1, (int) $this->value('SELECT COUNT(*) FROM customer_addresses'));
    }

    public function testAGuestDeliverySavesNoAddress(): void
    {
        $this->reserveDelivery();
        self::assertSame(0, (int) $this->value('SELECT COUNT(*) FROM customer_addresses'));
    }

    public function testTooFarSaysFromTheBakery(): void
    {
        $far = $this->json($this->request('POST', '/api/v1/public/delivery/check-address', ['street' => 'Plzeňská 3', 'city' => 'Praha 5', 'postcode' => '150 00']));
        self::assertSame('Vozíme do 5 km od pekárny. Objednávku si můžete vyzvednout v prodejně.', $far['message']);
    }
}
