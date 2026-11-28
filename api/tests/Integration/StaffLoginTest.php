<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

final class StaffLoginTest extends DatabaseTestCase
{
    public function testLoginSetsHttpOnlyCookieAndReturnsUser(): void
    {
        $response = $this->login(' Majitel@Test.cz ');

        self::assertSame(200, $response->getStatusCode());
        $data = $this->json($response);
        self::assertSame(self::OWNER_EMAIL, $data['user']['email']);
        self::assertSame('majitel', $data['user']['role']['slug']);
        self::assertContains('users.manage', $data['user']['permissions']);
        $cookies = implode("\n", $response->getHeader('Set-Cookie'));
        self::assertMatchesRegularExpression('/bakery_staff=[^;]+; Path=\/; SameSite=Lax; HttpOnly/', $cookies);
        self::assertStringNotContainsString('Max-Age', explode("\n", $cookies)[0], 'without remember the session cookie ends with the browser');
        self::assertSame($data['csrfToken'], $this->cookies['bakery_csrf'], 'CSRF token rotates on login');
        self::assertSame(1, $this->countRows("SELECT COUNT(*) FROM audit_log WHERE action = 'staff.login'"));
        self::assertSame(1, $this->countRows('SELECT COUNT(*) FROM staff_sessions'));
        self::assertSame(0, $this->countRows("SELECT COUNT(*) FROM staff_sessions WHERE token_hash = '" . $this->cookies['bakery_staff'] . "'"), 'only the hash is stored');
    }

    public function testRememberKeepsSessionThirtyDays(): void
    {
        $response = $this->login(remember: true);

        self::assertStringContainsString('Max-Age=2592000', $response->getHeader('Set-Cookie')[0]);
        $this->clock->advance('+29 days');
        self::assertSame(200, $this->request('GET', '/api/v1/admin/auth/me')->getStatusCode());
        $this->clock->advance('+2 days');
        self::assertSame(401, $this->request('GET', '/api/v1/admin/auth/me')->getStatusCode());
    }

    public function testShortSessionExpiresAfterTwelveIdleHours(): void
    {
        $this->login();
        $this->clock->advance('+11 hours');
        self::assertSame(200, $this->request('GET', '/api/v1/admin/auth/me')->getStatusCode(), 'activity slides the expiry');
        $this->clock->advance('+11 hours');
        self::assertSame(200, $this->request('GET', '/api/v1/admin/auth/me')->getStatusCode());
        $this->clock->advance('+13 hours');
        self::assertSame(401, $this->request('GET', '/api/v1/admin/auth/me')->getStatusCode());
    }

    public function testWrongPasswordAndUnknownEmailLookTheSame(): void
    {
        $wrong = $this->login(password: 'spatne-heslo');
        $unknown = $this->login('nikdo@test.cz', 'spatne-heslo');

        self::assertSame(401, $wrong->getStatusCode());
        self::assertSame(401, $unknown->getStatusCode());
        self::assertSame('E-mail nebo heslo nesedí.', $this->json($wrong)['error']['message']);
        self::assertSame($this->json($wrong)['error'], $this->json($unknown)['error']);
    }

    public function testValidationNamesTheFields(): void
    {
        $response = $this->request('POST', '/api/v1/admin/auth/login', ['email' => 'neni-email', 'password' => '']);

        self::assertSame(422, $response->getStatusCode());
        $fields = $this->json($response)['error']['fields'];
        self::assertArrayHasKey('email', $fields);
        self::assertArrayHasKey('password', $fields);
    }

    public function testFiveFailuresLockTheEmailForTenMinutes(): void
    {
        for ($i = 1; $i <= 4; $i++) {
            $response = $this->login(password: 'spatne');
            self::assertSame(401, $response->getStatusCode());
            self::assertSame(5 - $i, $this->json($response)['error']['attemptsLeft']);
            $this->clock->advance('+30 seconds');
        }
        $fifth = $this->login(password: 'spatne');
        self::assertSame(429, $fifth->getStatusCode());
        self::assertSame('login_locked', $this->json($fifth)['error']['code']);
        self::assertSame('600', $fifth->getHeaderLine('Retry-After'));

        $this->clock->advance('+9 minutes');
        $locked = $this->login();
        self::assertSame(429, $locked->getStatusCode(), 'even the right password is refused while locked');
        self::assertSame(60, $this->json($locked)['error']['retryAfter']);

        $this->clock->advance('+61 seconds');
        self::assertSame(200, $this->login()->getStatusCode());
    }

    public function testFailuresSpreadOverMoreThanTenMinutesDoNotLock(): void
    {
        for ($i = 0; $i < 6; $i++) {
            self::assertSame(401, $this->login(password: 'spatne')->getStatusCode());
            $this->clock->advance('+3 minutes');
        }
    }

    public function testSuccessResetsTheFailureCount(): void
    {
        for ($i = 0; $i < 4; $i++) {
            $this->login(password: 'spatne');
        }
        self::assertSame(200, $this->login()->getStatusCode());
        $response = $this->login(password: 'spatne');
        self::assertSame(4, $this->json($response)['error']['attemptsLeft']);
    }

    public function testBlockedUserCannotLogIn(): void
    {
        $this->createStaff('blok@test.cz', 'heslo-blokovane', 'prodavac', 'blocked');

        self::assertSame(401, $this->login('blok@test.cz', 'heslo-blokovane')->getStatusCode());
    }

    public function testMeNeedsSession(): void
    {
        $response = $this->request('GET', '/api/v1/admin/auth/me');

        self::assertSame(401, $response->getStatusCode());
        self::assertSame('unauthenticated', $this->json($response)['error']['code']);
    }

    public function testLogoutRevokesSessionAndAudits(): void
    {
        $this->login();
        $response = $this->request('POST', '/api/v1/admin/auth/logout');

        self::assertSame(204, $response->getStatusCode());
        self::assertArrayNotHasKey('bakery_staff', $this->cookies);
        self::assertSame(0, $this->countRows('SELECT COUNT(*) FROM staff_sessions'));
        self::assertSame(1, $this->countRows("SELECT COUNT(*) FROM audit_log WHERE action = 'staff.logout'"));
    }
}
