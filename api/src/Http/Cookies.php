<?php

declare(strict_types=1);

namespace Bakery\Http;

use Psr\Http\Message\ResponseInterface;

final class Cookies
{
    public const SESSION = 'bakery_staff';
    public const CSRF = 'bakery_csrf';
    public const CUSTOMER_SESSION = 'bakery_customer';
    public const WORKSHOP = 'bakery_workshop';

    public function __construct(private readonly bool $secure) {}

    public function set(
        ResponseInterface $response,
        string $name,
        string $value,
        ?int $maxAge,
        bool $httpOnly,
        string $sameSite = 'Lax',
    ): ResponseInterface {
        $parts = [rawurlencode($name) . '=' . rawurlencode($value), 'Path=/', 'SameSite=' . $sameSite];
        if ($maxAge !== null) {
            $parts[] = 'Max-Age=' . $maxAge;
        }
        if ($httpOnly) {
            $parts[] = 'HttpOnly';
        }
        if ($this->secure) {
            $parts[] = 'Secure';
        }

        return $response->withAddedHeader('Set-Cookie', implode('; ', $parts));
    }

    public function clear(ResponseInterface $response, string $name, bool $httpOnly): ResponseInterface
    {
        return $this->set($response, $name, '', 0, $httpOnly);
    }
}
