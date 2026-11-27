<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

final class HealthTest extends DatabaseTestCase
{
    public function testHealthReportsDatabaseAndQueue(): void
    {
        $response = $this->request('GET', '/api/v1/health');

        self::assertSame(200, $response->getStatusCode());
        $data = $this->json($response);
        self::assertSame('ok', $data['status']);
        self::assertSame(0, $data['mailQueue']);
        self::assertSame('2026-11-27T11:00:00+01:00', $data['time'], 'time is Europe/Prague');
        self::assertSame('nosniff', $response->getHeaderLine('X-Content-Type-Options'));
    }

    public function testUnknownRouteIsJson404(): void
    {
        $response = $this->request('GET', '/api/v1/nope');

        self::assertSame(404, $response->getStatusCode());
        self::assertSame('not_found', $this->json($response)['error']['code']);
    }
}
