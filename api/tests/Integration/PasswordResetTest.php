<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Support\Database;

final class PasswordResetTest extends DatabaseTestCase
{
    public function testUnknownEmailGetsTheSameAnswerAndNoMail(): void
    {
        $response = $this->request('POST', '/api/v1/admin/auth/forgot-password', ['email' => 'nikdo@test.cz']);

        self::assertSame(202, $response->getStatusCode());
        self::assertSame(0, $this->countRows('SELECT COUNT(*) FROM email_outbox'));
    }

    public function testFullResetFlowThroughTheOutbox(): void
    {
        $this->login();
        self::assertSame(1, $this->countRows('SELECT COUNT(*) FROM staff_sessions'));
        $this->cookies = [];

        self::assertSame(202, $this->request('POST', '/api/v1/admin/auth/forgot-password', ['email' => 'MAJITEL@test.cz'])->getStatusCode());
        self::assertSame(1, $this->countRows("SELECT COUNT(*) FROM email_outbox WHERE status = 'pending' AND template = 'staff_password_reset'"));
        self::assertSame(1, $this->countRows("SELECT COUNT(*) FROM audit_log WHERE action = 'staff.password_reset_requested'"));

        $result = $this->services->mailWorker()->runOnce();
        self::assertSame(['sent' => 1, 'failed' => 0], $result);
        $mail = $this->mailer->sent[0];
        self::assertSame(self::OWNER_EMAIL, $mail->toEmail);
        self::assertSame('Nové heslo do administrace', $mail->subject);
        self::assertStringContainsString('/admin/nove-heslo#token=', $mail->text);
        $token = $this->tokenFrom($mail->text);
        self::assertStringContainsString('Nastavit nové heslo', $mail->html);

        foreach (['kratke1', 'bez-cislic-heslo', '1234567890'] as $weak) {
            $response = $this->request('POST', '/api/v1/admin/auth/reset-password', ['token' => $token, 'password' => $weak]);
            self::assertSame(422, $response->getStatusCode(), $weak);
            self::assertSame('Heslo musí mít aspoň 8 znaků, písmeno a číslici.', $this->json($response)['error']['fields']['password']);
        }

        $oldSession = Database::run($this->pdo, 'SELECT id FROM staff_sessions')->fetchColumn();
        $ok = $this->request('POST', '/api/v1/admin/auth/reset-password', ['token' => $token, 'password' => 'nove-heslo-2026']);
        self::assertSame(200, $ok->getStatusCode());
        self::assertSame(self::OWNER_EMAIL, $this->json($ok)['user']['email'], 'signed in right away');
        self::assertSame(0, $this->countRows("SELECT COUNT(*) FROM staff_sessions WHERE id = {$oldSession}"), 'other devices are signed out');
        self::assertSame(200, $this->request('GET', '/api/v1/admin/auth/me')->getStatusCode());
        self::assertSame(1, $this->countRows("SELECT COUNT(*) FROM audit_log WHERE action = 'staff.password_reset'"));

        $this->cookies = [];
        self::assertSame(401, $this->login()->getStatusCode(), 'old password no longer works');
        self::assertSame(200, $this->login(password: 'nove-heslo-2026')->getStatusCode());

        $again = $this->request('POST', '/api/v1/admin/auth/reset-password', ['token' => $token, 'password' => 'jine-heslo-2027']);
        self::assertSame(410, $again->getStatusCode(), 'links are single-use');
    }

    public function testLinkExpiresAfterThirtyMinutes(): void
    {
        $this->request('POST', '/api/v1/admin/auth/forgot-password', ['email' => self::OWNER_EMAIL]);
        $this->services->mailWorker()->runOnce();
        $token = $this->tokenFrom($this->mailer->sent[0]->text);

        $this->clock->advance('+29 minutes');
        $this->clock->advance('+2 minutes');
        $response = $this->request('POST', '/api/v1/admin/auth/reset-password', ['token' => $token, 'password' => 'nove-heslo-2026']);

        self::assertSame(410, $response->getStatusCode());
        self::assertSame('reset_link_invalid', $this->json($response)['error']['code']);
    }

    public function testOnlyTheNewestLinkWorksAndRequestsAreCapped(): void
    {
        for ($i = 0; $i < 5; $i++) {
            self::assertSame(202, $this->request('POST', '/api/v1/admin/auth/forgot-password', ['email' => self::OWNER_EMAIL])->getStatusCode());
        }
        self::assertSame(3, $this->countRows('SELECT COUNT(*) FROM email_outbox'), 'max 3 links per hour');
        self::assertSame(1, $this->countRows('SELECT COUNT(*) FROM password_resets WHERE used_at IS NULL'));
    }

    public function testInvalidTokenIsRefused(): void
    {
        $response = $this->request('POST', '/api/v1/admin/auth/reset-password', ['token' => 'neplatny', 'password' => 'nove-heslo-2026']);

        self::assertSame(410, $response->getStatusCode());
    }

    private function tokenFrom(string $text): string
    {
        if (preg_match('~#token=([A-Za-z0-9_-]+)~', $text, $m) !== 1) {
            self::fail('No reset link in the e-mail');
        }

        return $m[1];
    }
}
