<?php

declare(strict_types=1);

namespace Bakery\Support;

final class Tokens
{
    /** URL-safe random token (256 bits). */
    public static function random(): string
    {
        return rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
    }

    public static function hash(string $token): string
    {
        return hash('sha256', $token);
    }
}
