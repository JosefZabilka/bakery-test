<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Support\Database;
use PHPUnit\Framework\Attributes\DataProvider;

/** Customer sign-up, login with lockout, verification, password reset, blocked/closed accounts. */
final class CustomerAuthTest extends CustomerTestCase
{
    public function testRegisterSignsInSendsVerificationAndAudits(): void
    {
        $response = $this->signUp();
        self::assertSame(201, $response->getStatusCode(), (string) $response->getBody());
        $cookie = implode("\n", $response->getHeader('Set-Cookie'));
        self::assertMatchesRegularExpression('/bakery_customer=[^;]+; Path=\/; SameSite=Lax; Max-Age=2592000; HttpOnly/', $cookie);
        $customer = $this->json($response)['customer'];
        self::assertSame(self::EMAIL, $customer['email']);
        self::assertSame('+420601234567', $customer['phone']);
        self::assertFalse($customer['emailVerified']);
        self::assertNotNull($customer['lastLoginAt']);

        $mail = $this->outbox('E01');
        self::assertCount(1, $mail);
        self::assertSame(self::EMAIL, $mail[0]['to_email']);
        self::assertStringContainsString('http://localhost:5180/ucet/overeni-emailu#token=', (string) $mail[0]['text_body']);
        self::assertSame(1, $this->countRows("SELECT COUNT(*) FROM audit_log WHERE action = 'customer.register' AND staff_user_id IS NULL"));
        self::assertSame(0, $this->countRows("SELECT COUNT(*) FROM customer_accounts WHERE password_hash NOT LIKE '\$argon2id\$%'"));

        $me = $this->request('GET', '/api/v1/me');
        self::assertSame(200, $me->getStatusCode());
        self::assertSame('Jana Nováková', $this->json($me)['customer']['name']);
    }

    public function testRegisterValidatesAndRefusesATakenEmail(): void
    {
        $response = $this->signUp(['name' => '', 'email' => 'nope', 'password' => 'kratke1', 'phone' => '12']);
        self::assertSame(422, $response->getStatusCode());
        $fields = $this->json($response)['error']['fields'];
        self::assertSame(['name', 'email', 'phone', 'password'], array_keys($fields));
        self::assertSame('Heslo musí mít aspoň 8 znaků, písmeno a číslici.', $fields['password']);
        self::assertSame(422, $this->signUp(['password' => 'jenpismena'])->getStatusCode(), 'needs a digit');
        self::assertSame(422, $this->signUp(['password' => '123456789'])->getStatusCode(), 'needs a letter');

        $this->registered();
        $this->newBrowser();
        $taken = $this->signUp(['email' => ' JANA@example.cz ']);
        self::assertSame(409, $taken->getStatusCode());
        self::assertSame('email_taken', $this->json($taken)['error']['code']);
        self::assertSame(1, $this->countRows('SELECT COUNT(*) FROM customer_accounts'));
    }

    public function testAccountTakesOverTheCustomerKnownByEmail(): void
    {
        $this->reserve();
        $customerId = $this->countRows("SELECT id FROM customers WHERE email = 'jana@example.cz'");
        $this->registered();
        self::assertSame(1, $this->countRows('SELECT COUNT(*) FROM customers'));
        self::assertSame($customerId, $this->countRows('SELECT customer_id FROM customer_accounts'));
    }

    public function testLoginUpdatesLastLoginAndUsesOneErrorForWrongPasswordAndUnknownEmail(): void
    {
        $this->registered();
        $this->setAccount('last_login_at', null);
        $this->newBrowser();

        $wrong = $this->customerLogin(self::EMAIL, 'Spatne-heslo1');
        $unknown = $this->customerLogin('nikdo@example.cz', 'Spatne-heslo1');
        self::assertSame(401, $wrong->getStatusCode());
        self::assertSame(401, $unknown->getStatusCode());
        self::assertSame($this->json($wrong)['error']['message'], $this->json($unknown)['error']['message']);
        self::assertSame('invalid_credentials', $this->json($wrong)['error']['code']);
        self::assertSame(401, $this->request('GET', '/api/v1/me')->getStatusCode());

        $this->clock->advance('+1 hour');
        $ok = $this->customerLogin(' Jana@Example.cz ');
        self::assertSame(200, $ok->getStatusCode(), (string) $ok->getBody());
        self::assertSame('2026-11-27 11:00:00', Database::run($this->pdo, 'SELECT last_login_at FROM customer_accounts')->fetchColumn());
        self::assertSame(200, $this->request('GET', '/api/v1/me')->getStatusCode());
        self::assertSame(422, $this->customerLogin('', '')->getStatusCode());
    }

    public function testFiveFailuresLockTheEmailForFifteenMinutes(): void
    {
        $this->registered();
        $this->newBrowser();
        for ($i = 1; $i <= 4; $i++) {
            $response = $this->customerLogin(self::EMAIL, 'Spatne-heslo' . $i);
            self::assertSame(401, $response->getStatusCode());
            self::assertSame(5 - $i, $this->json($response)['error']['attemptsLeft']);
        }
        $locked = $this->customerLogin(self::EMAIL, 'Spatne-heslo5');
        self::assertSame(429, $locked->getStatusCode());
        self::assertSame('login_locked', $this->json($locked)['error']['code']);
        self::assertSame('900', $locked->getHeaderLine('Retry-After'));
        self::assertStringContainsString('na 15 minut', $this->json($locked)['error']['message']);

        // The right password does not open a locked e-mail, and retrying does not extend the lock.
        $this->clock->advance('+14 minutes 59 seconds');
        self::assertSame(429, $this->customerLogin()->getStatusCode());
        $this->clock->advance('+1 second');
        self::assertSame(200, $this->customerLogin()->getStatusCode());

        // Staff keep their own 10-minute lock: the customer scope does not touch it.
        self::assertSame(0, $this->countRows("SELECT COUNT(*) FROM login_attempts WHERE scope = 'staff'"));
    }

    public function testLogoutEndsOnlyThisDevice(): void
    {
        $this->registered();
        $phone = $this->cookies;
        $this->newBrowser();
        self::assertSame(200, $this->customerLogin()->getStatusCode());

        $out = $this->request('POST', '/api/v1/auth/logout', []);
        self::assertSame(204, $out->getStatusCode());
        self::assertStringContainsString('bakery_customer=; Path=/; SameSite=Lax; Max-Age=0', implode("\n", $out->getHeader('Set-Cookie')));
        self::assertSame(401, $this->request('GET', '/api/v1/me')->getStatusCode());
        self::assertSame(401, $this->request('POST', '/api/v1/auth/logout', [])->getStatusCode());
        // The website's session check: 200 with no customer instead of a 401.
        $session = $this->request('GET', '/api/v1/auth/session');
        self::assertSame(200, $session->getStatusCode());
        self::assertSame(['customer' => null], $this->json($session));
        self::assertSame('no-store', $session->getHeaderLine('Cache-Control'));

        $this->cookies = $phone;
        self::assertSame(200, $this->request('GET', '/api/v1/me')->getStatusCode());
        self::assertSame(self::EMAIL, $this->json($this->request('GET', '/api/v1/auth/session'))['customer']['email']);
    }

    public function testSessionLastsThirtyDays(): void
    {
        $this->registered();
        $this->clock->advance('+29 days 23 hours');
        self::assertSame(200, $this->request('GET', '/api/v1/me')->getStatusCode());
        $this->clock->advance('+1 hour');
        self::assertSame(401, $this->request('GET', '/api/v1/me')->getStatusCode());
    }

    public function testStateChangesNeedTheCsrfToken(): void
    {
        $this->registered();
        $response = $this->request('POST', '/api/v1/auth/logout', [], [], false);
        self::assertSame(403, $response->getStatusCode());
        $this->newBrowser();
        self::assertSame(403, $this->request('POST', '/api/v1/auth/login', ['email' => self::EMAIL, 'password' => self::PASSWORD], [], false)->getStatusCode());
        self::assertSame(403, $this->request('POST', '/api/v1/auth/login', ['email' => self::EMAIL, 'password' => self::PASSWORD], ['Origin' => 'https://evil.example'])->getStatusCode());
    }

    public function testVerifyEmailOnceWithinTwentyFourHours(): void
    {
        $this->registered();
        $token = $this->mailedToken('E01');
        $this->newBrowser();

        $ok = $this->request('POST', '/api/v1/auth/verify-email', ['token' => $token]);
        self::assertSame(200, $ok->getStatusCode(), (string) $ok->getBody());
        self::assertSame(['verified' => true, 'alreadyVerified' => false], $this->json($ok));
        self::assertSame(['verified' => true, 'alreadyVerified' => true], $this->json($this->request('POST', '/api/v1/auth/verify-email', ['token' => $token])));
        self::assertSame(1, $this->countRows('SELECT COUNT(*) FROM customer_accounts WHERE email_verified_at IS NOT NULL'));

        $bad = $this->request('POST', '/api/v1/auth/verify-email', ['token' => 'nesmysl']);
        self::assertSame(404, $bad->getStatusCode());
        self::assertSame('verify_link_invalid', $this->json($bad)['error']['code']);
    }

    public function testExpiredVerificationLinkAndResend(): void
    {
        $this->registered();
        $first = $this->mailedToken('E01');

        // "Poslat znovu" within 60 s sends nothing (the answer is the same).
        $this->clock->advance('+30 seconds');
        self::assertSame(202, $this->request('POST', '/api/v1/auth/resend-verification', [])->getStatusCode());
        self::assertCount(1, $this->outbox('E01'));

        $this->clock->advance('+24 hours');
        $expired = $this->request('POST', '/api/v1/auth/verify-email', ['token' => $first]);
        self::assertSame(410, $expired->getStatusCode());
        self::assertSame('verify_link_expired', $this->json($expired)['error']['code']);

        // From the expired-link page without a session: by e-mail.
        $this->newBrowser();
        self::assertSame(202, $this->request('POST', '/api/v1/auth/resend-verification', ['email' => self::EMAIL])->getStatusCode());
        self::assertCount(2, $this->outbox('E01'));
        self::assertSame(202, $this->request('POST', '/api/v1/auth/resend-verification', ['email' => 'nikdo@example.cz'])->getStatusCode());
        self::assertCount(2, $this->outbox('E01'));

        $second = $this->mailedToken('E01');
        self::assertSame(200, $this->request('POST', '/api/v1/auth/verify-email', ['token' => $second])->getStatusCode());
        // Verified: no more links.
        $this->clock->advance('+2 minutes');
        $this->request('POST', '/api/v1/auth/resend-verification', ['email' => self::EMAIL]);
        self::assertCount(2, $this->outbox('E01'));
    }

    public function testForgotAndResetPassword(): void
    {
        $this->registered();
        $old = $this->cookies;
        $this->newBrowser();

        $unknown = $this->request('POST', '/api/v1/auth/forgot-password', ['email' => 'nikdo@example.cz']);
        self::assertSame(202, $unknown->getStatusCode());
        self::assertCount(0, $this->outbox('E06'));

        self::assertSame(202, $this->request('POST', '/api/v1/auth/forgot-password', ['email' => self::EMAIL])->getStatusCode());
        self::assertCount(1, $this->outbox('E06'));
        self::assertStringContainsString('http://localhost:5180/ucet/nove-heslo#token=', (string) $this->outbox('E06')[0]['text_body']);
        // Resend only after 60 s.
        $this->clock->advance('+59 seconds');
        $this->request('POST', '/api/v1/auth/forgot-password', ['email' => self::EMAIL]);
        self::assertCount(1, $this->outbox('E06'));
        $this->clock->advance('+1 second');
        $this->request('POST', '/api/v1/auth/forgot-password', ['email' => self::EMAIL]);
        self::assertCount(2, $this->outbox('E06'));
        $token = $this->mailedToken('E06');
        self::assertSame(410, $this->request('POST', '/api/v1/auth/reset-password', ['token' => $this->mailedToken('E06', 0), 'password' => 'Nove-heslo-1'])->getStatusCode(), 'only the newest link works');

        self::assertSame(422, $this->request('POST', '/api/v1/auth/reset-password', ['token' => $token, 'password' => 'slabe'])->getStatusCode());
        $reset = $this->request('POST', '/api/v1/auth/reset-password', ['token' => $token, 'password' => 'Nove-heslo-1']);
        self::assertSame(200, $reset->getStatusCode(), (string) $reset->getBody());
        self::assertTrue($this->json($reset)['customer']['emailVerified'], 'the link proved the e-mail');
        self::assertSame(200, $this->request('GET', '/api/v1/me')->getStatusCode(), 'this device is signed in');
        self::assertSame(410, $this->request('POST', '/api/v1/auth/reset-password', ['token' => $token, 'password' => 'Jine-heslo-2'])->getStatusCode(), 'single use');

        $this->cookies = $old;
        self::assertSame(401, $this->request('GET', '/api/v1/me')->getStatusCode(), 'other devices are signed out');
        $this->newBrowser();
        self::assertSame(401, $this->customerLogin()->getStatusCode());
        self::assertSame(200, $this->customerLogin(self::EMAIL, 'Nove-heslo-1')->getStatusCode());
    }

    public function testResetLinkExpiresAfterSixtyMinutes(): void
    {
        $this->registered();
        $this->request('POST', '/api/v1/auth/forgot-password', ['email' => self::EMAIL]);
        $token = $this->mailedToken('E06');
        $this->clock->advance('+60 minutes');
        $response = $this->request('POST', '/api/v1/auth/reset-password', ['token' => $token, 'password' => 'Nove-heslo-1']);
        self::assertSame(410, $response->getStatusCode());
        self::assertSame('reset_link_invalid', $this->json($response)['error']['code']);
    }

    /** @return iterable<string, array{string}> */
    public static function refusedStates(): iterable
    {
        yield 'blocked' => ['blocked_at'];
        yield 'closed' => ['closed_at'];
    }

    #[DataProvider('refusedStates')]
    public function testBlockedOrClosedAccountIsRefusedEverywhere(string $column): void
    {
        $this->registered();
        $this->request('POST', '/api/v1/auth/forgot-password', ['email' => self::EMAIL]);
        $resetToken = $this->mailedToken('E06');
        $this->setAccount($column, '2026-11-27 09:00:00');

        // The open session ends at once.
        self::assertSame(401, $this->request('GET', '/api/v1/me')->getStatusCode());
        self::assertNull($this->json($this->request('GET', '/api/v1/auth/session'))['customer']);

        // Login answers like a wrong password.
        $this->newBrowser();
        $login = $this->customerLogin();
        self::assertSame(401, $login->getStatusCode());
        self::assertSame('invalid_credentials', $this->json($login)['error']['code']);

        // No new links, and an older reset link no longer works.
        $this->clock->advance('+2 minutes');
        self::assertSame(202, $this->request('POST', '/api/v1/auth/forgot-password', ['email' => self::EMAIL])->getStatusCode());
        self::assertCount(1, $this->outbox('E06'));
        self::assertSame(410, $this->request('POST', '/api/v1/auth/reset-password', ['token' => $resetToken, 'password' => 'Nove-heslo-1'])->getStatusCode());

        // Not even as a guest with that e-mail (any case).
        $guest = $this->submit(['customer' => ['name' => 'Jana', 'email' => 'Jana@Example.cz']]);
        self::assertSame(403, $guest->getStatusCode());
        self::assertSame('account_blocked', $this->json($guest)['error']['code']);
        self::assertStringContainsString('+420 601 234 567', $this->json($guest)['error']['message']);
        self::assertSame(0, $this->countRows('SELECT COUNT(*) FROM reservations'));
        // Others still order.
        self::assertSame(201, $this->submit(['customer' => ['name' => 'Petr', 'email' => 'petr@example.cz']])->getStatusCode());
        // A taken e-mail stays taken.
        self::assertSame(409, $this->signUp()->getStatusCode());
    }

    public function testRegistrationIsRateLimitedPerIp(): void
    {
        for ($i = 0; $i < 10; $i++) {
            $this->newBrowser();
            self::assertSame(201, $this->signUp(['email' => "z{$i}@example.cz"])->getStatusCode());
        }
        $this->newBrowser();
        self::assertSame(429, $this->signUp(['email' => 'z10@example.cz'])->getStatusCode());
    }
}
