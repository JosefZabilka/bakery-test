<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Support\Database;
use Psr\Http\Message\ResponseInterface;

/** Shop fixture plus customer sign-up helpers (phase 3). */
abstract class CustomerTestCase extends ShopTestCase
{
    protected const EMAIL = 'jana@example.cz';
    protected const PASSWORD = 'Rohlik-2026';

    /** @param array<string, mixed> $override */
    protected function signUp(array $override = []): ResponseInterface
    {
        return $this->request('POST', '/api/v1/auth/register', $override + [
            'name' => 'Jana Nováková', 'email' => self::EMAIL, 'password' => self::PASSWORD, 'phone' => '601 234 567',
        ]);
    }

    /** @return array<string, mixed> the signed-in customer */
    protected function registered(string $email = self::EMAIL): array
    {
        $response = $this->signUp(['email' => $email]);
        self::assertSame(201, $response->getStatusCode(), (string) $response->getBody());

        return $this->json($response)['customer'];
    }

    protected function customerLogin(string $email = self::EMAIL, string $password = self::PASSWORD): ResponseInterface
    {
        return $this->request('POST', '/api/v1/auth/login', ['email' => $email, 'password' => $password]);
    }

    /** Token from the newest (or the $index-th) e-mail of a template (link …#token=…). */
    protected function mailedToken(string $template, int $index = -1): string
    {
        $mails = $this->outbox($template);
        self::assertNotEmpty($mails, "no {$template} e-mail");
        $mail = $mails[$index < 0 ? count($mails) - 1 : $index];
        self::assertSame(1, preg_match('/#token=([A-Za-z0-9_-]+)/', (string) $mail['text_body'], $m));

        return (string) ($m[1] ?? '');
    }

    protected function setAccount(string $column, ?string $value, string $email = self::EMAIL): void
    {
        Database::run($this->pdo, "UPDATE customer_accounts SET {$column} = ? WHERE email = ?", [$value, $email]);
    }

    /**
     * Someone else's reservation from another browser (a signed-in checkout would be filed
     * under the account).
     *
     * @param array<string, mixed> $override
     * @return array<string, mixed>
     */
    protected function reserveAsOther(array $override = []): array
    {
        $jar = $this->cookies;
        $this->newBrowser();
        $r = $this->reserve($override + ['customer' => ['name' => 'Petr Jiný', 'email' => 'petr@example.cz']]);
        $this->cookies = $jar;

        return $r;
    }

    /** Switches the cookie jar to a fresh browser (no session, no CSRF cookie). */
    protected function newBrowser(): void
    {
        $this->cookies = [];
    }
}
