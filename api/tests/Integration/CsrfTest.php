<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

final class CsrfTest extends DatabaseTestCase
{
    public function testPostWithoutTokenIsRefused(): void
    {
        $response = $this->request('POST', '/api/v1/admin/auth/login', ['email' => self::OWNER_EMAIL, 'password' => self::OWNER_PASSWORD], [], false);

        self::assertSame(403, $response->getStatusCode());
        self::assertSame('csrf_failed', $this->json($response)['error']['code']);
    }

    public function testHeaderMustMatchCookie(): void
    {
        $this->request('GET', '/api/v1/csrf');
        $response = $this->request('POST', '/api/v1/admin/auth/login', ['email' => self::OWNER_EMAIL, 'password' => self::OWNER_PASSWORD], ['X-CSRF-Token' => 'jiny-token'], false);

        self::assertSame(403, $response->getStatusCode());
    }

    public function testForeignOriginIsRefused(): void
    {
        $response = $this->request('POST', '/api/v1/admin/auth/forgot-password', ['email' => self::OWNER_EMAIL], ['Origin' => 'https://evil.example']);

        self::assertSame(403, $response->getStatusCode());
        self::assertSame('origin_denied', $this->json($response)['error']['code']);
    }

    public function testCsrfCookieIsReadableStrictAndIssuedOnce(): void
    {
        $first = $this->request('GET', '/api/v1/csrf');
        $cookie = $first->getHeaderLine('Set-Cookie');
        self::assertStringContainsString('SameSite=Strict', $cookie);
        self::assertStringNotContainsString('HttpOnly', $cookie);
        self::assertSame($this->cookies['bakery_csrf'], $this->json($first)['csrfToken']);

        self::assertSame('', $this->request('GET', '/api/v1/csrf')->getHeaderLine('Set-Cookie'));
    }

    public function testSessionIsBoundToItsCsrfToken(): void
    {
        $this->login();
        $session = $this->cookies['bakery_staff'];
        // Another tab/attacker with a valid double-submit pair of its own, but not this session's token.
        $this->cookies = ['bakery_staff' => $session, 'bakery_csrf' => 'cizi-token'];
        $response = $this->request('POST', '/api/v1/admin/auth/logout');

        self::assertSame(403, $response->getStatusCode());
        self::assertSame(1, $this->countRows('SELECT COUNT(*) FROM staff_sessions'));
    }

    public function testMeRebindsALostCsrfCookie(): void
    {
        $this->login(remember: true);
        unset($this->cookies['bakery_csrf']);

        $me = $this->request('GET', '/api/v1/admin/auth/me');
        self::assertSame(200, $me->getStatusCode());
        self::assertSame($this->json($me)['csrfToken'], $this->cookies['bakery_csrf']);
        self::assertSame(204, $this->request('POST', '/api/v1/admin/auth/logout')->getStatusCode());
    }
}
