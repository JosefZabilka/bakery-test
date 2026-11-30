<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Support\Database;
use Psr\Http\Message\ResponseInterface;

/** Publishable site keys, «Povolené domény» CORS and the connection status (goal #32, impact §3.3). */
final class SiteKeysCorsTest extends AdminPhase4TestCase
{
    private const PARTNER = 'https://www.partner.cz';

    public function testOwnerCreatesListsAndRevokesKeys(): void
    {
        $this->loginOwner();
        $created = $this->send('POST', '/api/v1/admin/site-keys', ['name' => ' Web pekárny ', 'kind' => 'live'], 201);
        self::assertMatchesRegularExpression('/^pk_live_[0-9a-f]{32}$/', $created['secret']);
        self::assertSame('pk_live_…' . substr($created['secret'], -4), $created['key']['masked']);
        self::assertSame('Web pekárny', $created['key']['name']);
        self::assertSame('Test majitel', $created['key']['createdBy']);
        self::assertTrue($created['key']['active']);
        self::assertSame(hash('sha256', $created['secret']), Database::run($this->pdo, 'SELECT key_hash FROM site_keys')->fetchColumn());
        self::assertSame(0, $this->countRows("SELECT COUNT(*) FROM site_keys WHERE key_hash LIKE 'pk_%'"));
        self::assertStringNotContainsString($created['secret'], (string) Database::run($this->pdo, 'SELECT GROUP_CONCAT(after_json) FROM audit_log')->fetchColumn());

        $test = $this->send('POST', '/api/v1/admin/site-keys', ['name' => 'Zkoušky', 'kind' => 'test'], 201);
        self::assertStringStartsWith('pk_test_', $test['secret']);
        $list = $this->getJson('/api/v1/admin/site-keys')['keys'];
        self::assertCount(2, $list);
        self::assertArrayNotHasKey('secret', $list[0]);

        $revoked = $this->send('POST', "/api/v1/admin/site-keys/{$test['key']['id']}/revoke", null, 200)['key'];
        self::assertFalse($revoked['active']);
        self::assertNotNull($revoked['revokedAt']);
        $this->send('POST', "/api/v1/admin/site-keys/{$test['key']['id']}/revoke", null, 200);
        self::assertSame(1, $this->countRows("SELECT COUNT(*) FROM audit_log WHERE action = 'site_key.revoke'"), 'revoking twice is a no-op');
        self::assertSame([true, false], array_column($this->getJson('/api/v1/admin/site-keys')['keys'], 'active'), 'active first');
        $this->send('POST', '/api/v1/admin/site-keys/999/revoke', null, 404);

        self::assertArrayHasKey('name', $this->send('POST', '/api/v1/admin/site-keys', ['name' => ''], 422)['error']['fields']);
        self::assertArrayHasKey('kind', $this->send('POST', '/api/v1/admin/site-keys', ['name' => 'X', 'kind' => 'prod'], 422)['error']['fields']);
        for ($i = 1; $i < 10; ++$i) {
            $this->send('POST', '/api/v1/admin/site-keys', ['name' => "Klíč {$i}"], 201);
        }
        self::assertSame('too_many_keys', $this->send('POST', '/api/v1/admin/site-keys', ['name' => 'Jedenáctý'], 409)['error']['code']);
    }

    public function testPreflightOnlyForAllowedOriginsAndPublicRoutes(): void
    {
        $this->allowPartner();
        $this->newBrowser();

        $ok = $this->preflight('/api/v1/public/reservations', self::PARTNER);
        self::assertSame(204, $ok->getStatusCode());
        self::assertSame(self::PARTNER, $ok->getHeaderLine('Access-Control-Allow-Origin'));
        self::assertSame('true', $ok->getHeaderLine('Access-Control-Allow-Credentials'));
        self::assertStringContainsString('X-Site-Key', $ok->getHeaderLine('Access-Control-Allow-Headers'));
        self::assertStringContainsString('X-CSRF-Token', $ok->getHeaderLine('Access-Control-Allow-Headers'));
        self::assertStringContainsString('Origin', $ok->getHeaderLine('Vary'));

        $evil = $this->preflight('/api/v1/public/reservations', 'https://evil.example');
        self::assertSame(403, $evil->getStatusCode());
        self::assertSame('', $evil->getHeaderLine('Access-Control-Allow-Origin'));

        $admin = $this->preflight('/api/v1/admin/reservations', self::PARTNER);
        self::assertSame('', $admin->getHeaderLine('Access-Control-Allow-Origin'), 'admin is never cross-origin');
        self::assertSame('', $this->request('GET', '/api/v1/admin/auth/me', null, ['Origin' => self::PARTNER])->getHeaderLine('Access-Control-Allow-Origin'));
    }

    public function testPartnerWithSiteKeyReservesWithoutTheCsrfCookie(): void
    {
        $secret = $this->allowPartner();
        $this->newBrowser();

        $response = $this->request('POST', '/api/v1/public/reservations', $this->body(), ['Origin' => self::PARTNER, 'X-Site-Key' => $secret], false);
        self::assertSame(201, $response->getStatusCode(), (string) $response->getBody());
        self::assertSame(self::PARTNER, $response->getHeaderLine('Access-Control-Allow-Origin'));

        $traffic = Database::all($this->pdo, 'SELECT * FROM web_traffic')[0];
        self::assertSame(['2026-11-27', self::PARTNER, 1, 0, 1], [$traffic['day'], $traffic['origin'], (int) $traffic['accepted'], (int) $traffic['rejected'], (int) $traffic['reservations']]);
        self::assertSame(self::PARTNER, Database::run($this->pdo, 'SELECT last_origin FROM site_keys')->fetchColumn());

        // Reading the catalogue works the same, with CORS headers.
        $products = $this->request('GET', '/api/v1/public/products?date=' . self::SAT, null, ['Origin' => self::PARTNER, 'X-Site-Key' => $secret]);
        self::assertSame(200, $products->getStatusCode());
        self::assertSame(self::PARTNER, $products->getHeaderLine('Access-Control-Allow-Origin'));

        $this->loginOwner();
        $status = $this->getJson('/api/v1/admin/web-connection')['status'];
        self::assertSame('connected', $status['state']);
        self::assertSame(self::PARTNER, $status['lastOrigin']);
        self::assertSame(['accepted' => 2, 'rejected' => 0, 'reservations' => 1], $status['today']);
        // «Napojení na web» fills its snippets with these (T-1193): system from ADMIN_URL, web from settings.
        self::assertSame([
            'systemUrl' => 'http://localhost:5181',
            'apiUrl' => 'http://localhost:5181/api/v1',
            'adminUrl' => 'http://localhost:5181/admin',
            'webUrl' => 'https://pekarnaulipy.cz',
        ], $this->getJson('/api/v1/admin/web-connection')['installation']);
        self::assertNotNull($this->getJson('/api/v1/admin/site-keys')['keys'][0]['lastUsedAt']);

        $check = $this->send('POST', '/api/v1/admin/web-connection/check', ['url' => 'https://www.partner.cz/objednavky'], 200)['check'];
        self::assertSame(['ok' => true, 'origin' => self::PARTNER, 'allowed' => true], array_slice($check, 0, 3));
        self::assertFalse($this->send('POST', '/api/v1/admin/web-connection/check', ['url' => 'https://jiny.cz'], 200)['check']['ok']);
        $this->send('POST', '/api/v1/admin/web-connection/check', ['url' => 'neni adresa'], 422);
        $this->clock->advance('+24 hours +1 second');
        $this->loginOwner();
        self::assertFalse($this->send('POST', '/api/v1/admin/web-connection/check', ['url' => self::PARTNER], 200)['check']['ok'], 'only the last 24 h count');
    }

    public function testPartnerWithoutKeyStillNeedsTheCookiePairAndBadKeysAreRefused(): void
    {
        $secret = $this->allowPartner();
        $this->newBrowser();

        $noKey = $this->request('POST', '/api/v1/public/reservations', $this->body(), ['Origin' => self::PARTNER], false);
        self::assertSame(403, $noKey->getStatusCode());
        self::assertSame('csrf_failed', $this->json($noKey)['error']['code']);
        self::assertSame(self::PARTNER, $noKey->getHeaderLine('Access-Control-Allow-Origin'), 'the page can read the error');

        // Same-site subdomain: the cookie pair from /csrf works without a key.
        self::assertSame(201, $this->request('POST', '/api/v1/public/reservations', $this->body(), ['Origin' => self::PARTNER])->getStatusCode());

        $this->newBrowser();
        $bad = $this->request('POST', '/api/v1/public/reservations', $this->body(), ['Origin' => self::PARTNER, 'X-Site-Key' => 'pk_live_' . str_repeat('0', 32)], false);
        self::assertSame(401, $bad->getStatusCode());
        self::assertSame('site_key_invalid', $this->json($bad)['error']['code']);

        $this->loginOwner();
        $this->send('POST', '/api/v1/admin/site-keys/1/revoke', null, 200);
        $this->newBrowser();
        $revoked = $this->request('GET', '/api/v1/public/products?date=' . self::SAT, null, ['Origin' => self::PARTNER, 'X-Site-Key' => $secret]);
        self::assertSame(401, $revoked->getStatusCode(), 'a revoked key stops working at once');
        self::assertSame(self::PARTNER, $revoked->getHeaderLine('Access-Control-Allow-Origin'));
        self::assertSame(1, $this->countRows('SELECT COUNT(*) FROM reservations'));
    }

    public function testPartnerOriginCannotUseAdminAndForeignOriginsAreRefusedAndCounted(): void
    {
        $secret = $this->allowPartner();
        $this->newBrowser();

        $login = $this->request('POST', '/api/v1/admin/auth/login', ['email' => self::OWNER_EMAIL, 'password' => self::OWNER_PASSWORD], ['Origin' => self::PARTNER]);
        self::assertSame('origin_denied', $this->json($login)['error']['code']);

        $evil = $this->request('POST', '/api/v1/public/reservations', $this->body(), ['Origin' => 'https://evil.example', 'X-Site-Key' => $secret]);
        self::assertSame(403, $evil->getStatusCode());
        self::assertSame('origin_denied', $this->json($evil)['error']['code']);
        self::assertSame('', $evil->getHeaderLine('Access-Control-Allow-Origin'));
        $read = $this->request('GET', '/api/v1/public/settings', null, ['Origin' => 'https://evil.example']);
        self::assertSame(200, $read->getStatusCode(), 'served, but the browser hides it');
        self::assertSame('', $read->getHeaderLine('Access-Control-Allow-Origin'));
        self::assertSame(0, $this->countRows('SELECT COUNT(*) FROM reservations'));
        self::assertSame(2, (int) Database::run($this->pdo, "SELECT rejected FROM web_traffic WHERE origin = 'https://evil.example'")->fetchColumn());

        $this->loginOwner();
        self::assertSame(2, $this->getJson('/api/v1/admin/web-connection')['status']['today']['rejected']);
    }

    public function testOwnWebUrlIsFirstPartyAndTheDevOriginsNeedNoDatabase(): void
    {
        // setUp stores web_url https://pekarnaulipy.cz: its origin may post with the cookie pair (no CORS tally).
        $this->newBrowser();
        self::assertSame(201, $this->request('POST', '/api/v1/public/reservations', $this->body(), ['Origin' => 'https://pekarnaulipy.cz'])->getStatusCode());
        self::assertSame(0, $this->countRows('SELECT COUNT(*) FROM web_traffic'));

        // .env ALLOWED_ORIGINS answer even with the settings table unreadable.
        $this->pdo->exec('RENAME TABLE settings TO settings_off');
        try {
            $response = $this->request('POST', '/api/v1/admin/auth/forgot-password', ['email' => 'nikdo@test.cz'], ['Origin' => 'http://localhost:5181']);
            self::assertNotSame('origin_denied', $this->json($response)['error']['code'] ?? null);
        } finally {
            $this->pdo->exec('RENAME TABLE settings_off TO settings');
        }
    }

    public function testStatusStates(): void
    {
        $this->loginOwner();
        self::assertSame('not_needed', $this->getJson('/api/v1/admin/web-connection')['status']['state']);
        $this->send('PUT', '/api/v1/admin/settings/web', ['values' => ['web_mode' => 'other_domain', 'web_url' => self::PARTNER]], 200);
        self::assertSame('not_set_up', $this->getJson('/api/v1/admin/web-connection')['status']['state']);
        $this->allowPartner();
        self::assertSame('waiting', $this->getJson('/api/v1/admin/web-connection')['status']['state']);
    }

    /** Stores the partner origin and returns a fresh live key. */
    private function allowPartner(): string
    {
        $this->loginOwner();
        $this->send('PUT', '/api/v1/admin/settings/web', ['values' => ['allowed_origins' => [self::PARTNER]]], 200);

        return $this->send('POST', '/api/v1/admin/site-keys', ['name' => 'Web'], 201)['secret'];
    }

    private function preflight(string $path, string $origin): ResponseInterface
    {
        return $this->request('OPTIONS', $path, null, ['Origin' => $origin, 'Access-Control-Request-Method' => 'POST', 'Access-Control-Request-Headers' => 'content-type,x-site-key'], false);
    }
}
