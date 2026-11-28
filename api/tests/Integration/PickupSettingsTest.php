<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

final class PickupSettingsTest extends ShopTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        $this->login();
    }

    public function testRoundTripAndRuleChangesOnlyAffectNewOrders(): void
    {
        $old = $this->reserve();
        $settings = $this->json($this->request('GET', '/api/v1/admin/settings/pickup'));
        self::assertCount(7, $settings['openingHours']);
        self::assertCount(14, $settings['windows']);
        self::assertTrue($settings['rules']['selfCancelEnabled']);

        $body = $this->form($settings);
        $body['selfCancel'] = ['daysBefore' => 2, 'time' => '12:00'];
        $body['cutoffTime'] = '16:00';
        $saved = $this->request('PUT', '/api/v1/admin/settings/pickup', $body);
        self::assertSame(200, $saved->getStatusCode(), (string) $saved->getBody());
        self::assertSame(['daysBefore' => 2, 'time' => '12:00'], $this->json($saved)['rules']['selfCancel']);

        $new = $this->reserve(['date' => '2026-11-30']);
        self::assertSame('2026-11-28T12:00:00+01:00', $new['cancelUntil']);
        $detail = $this->json($this->request('GET', "/api/v1/public/reservations/{$old['number']}?t=" . rawurlencode($old['token'])))['reservation'];
        self::assertSame('2026-11-27T18:00:00+01:00', $detail['cancelUntil'], 'stored deadline kept');
        self::assertSame(1, $this->countRows("SELECT COUNT(*) FROM audit_log WHERE action = 'settings.pickup'"));
    }

    public function testValidation(): void
    {
        $body = $this->form($this->json($this->request('GET', '/api/v1/admin/settings/pickup')));
        $body['windows'][] = ['weekday' => 1, 'start' => '08:00', 'end' => '10:00', 'capacity' => 5];
        $body['windows'][] = ['weekday' => 1, 'start' => '17:00', 'end' => '19:00', 'capacity' => 5];
        $body['selfCancel'] = ['daysBefore' => 0, 'time' => '08:00'];
        $body['largeSelfCancel'] = ['daysBefore' => 15, 'time' => '18:00'];
        $body['daysAhead'] = 0;
        $body['cutoffTime'] = '25:00';
        $response = $this->request('PUT', '/api/v1/admin/settings/pickup', $body);
        self::assertSame(422, $response->getStatusCode());
        $fields = $this->json($response)['error']['fields'];
        self::assertStringContainsString('Překrývá se s časem 07:00–09:00', $fields['windows.14']);
        self::assertStringContainsString('otevírací době 07:00–18:00', $fields['windows.15']);
        self::assertArrayHasKey('selfCancel.time', $fields, 'deadline after the first window start');
        self::assertArrayHasKey('largeSelfCancel.daysBefore', $fields);
        self::assertArrayHasKey('daysAhead', $fields);
        self::assertArrayHasKey('cutoffTime', $fields);
    }

    public function testRemovedWindowIsSoftDeletedAndReservationsKeepIt(): void
    {
        $r = $this->reserve(['windowId' => $this->windowId(self::SAT, '09:00')]);
        $settings = $this->json($this->request('GET', '/api/v1/admin/settings/pickup'));
        $body = $this->form($settings);
        $body['windows'] = array_values(array_filter($body['windows'], static fn(array $w): bool => !($w['weekday'] === 6 && $w['start'] === '09:00')));
        self::assertSame(200, $this->request('PUT', '/api/v1/admin/settings/pickup', $body)->getStatusCode());

        $windows = $this->json($this->request('GET', '/api/v1/public/pickup-windows?date=' . self::SAT))['windows'];
        self::assertSame(['07:00'], array_column($windows, 'start'));
        $detail = $this->json($this->request('GET', "/api/v1/public/reservations/{$r['number']}?t=" . rawurlencode($r['token'])))['reservation'];
        self::assertSame(['start' => '09:00', 'end' => '11:00'], $detail['window']);
    }

    public function testClosedDays(): void
    {
        $this->reserve(['date' => '2026-11-30']);
        $added = $this->request('POST', '/api/v1/admin/closed-days', ['date' => '2026-11-30', 'note' => 'Dovolená']);
        self::assertSame(201, $added->getStatusCode());
        self::assertSame(1, $this->json($added)['closedDay']['reservations'], 'the admin warns about existing orders');
        self::assertFalse(array_column($this->json($this->request('GET', '/api/v1/public/days'))['days'], null, 'date')['2026-11-30']['open']);
        self::assertSame(422, $this->request('POST', '/api/v1/admin/closed-days', ['date' => '2026-11-01'])->getStatusCode());
        self::assertCount(1, $this->json($this->request('GET', '/api/v1/admin/closed-days'))['closedDays']);
        self::assertSame(204, $this->request('DELETE', '/api/v1/admin/closed-days/2026-11-30')->getStatusCode());
        self::assertSame(404, $this->request('DELETE', '/api/v1/admin/closed-days/2026-11-30')->getStatusCode());
    }

    /**
     * @param array<string, mixed> $settings
     * @return array<string, mixed>
     */
    private function form(array $settings): array
    {
        return [
            'openingHours' => $settings['openingHours'],
            'windows' => $settings['windows'],
            'cutoffTime' => $settings['rules']['cutoffTime'],
            'daysAhead' => $settings['rules']['daysAhead'],
            'selfCancelEnabled' => $settings['rules']['selfCancelEnabled'],
            'selfCancel' => $settings['rules']['selfCancel'],
            'largeSelfCancel' => $settings['rules']['largeSelfCancel'],
        ];
    }
}
