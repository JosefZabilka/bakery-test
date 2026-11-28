<?php

declare(strict_types=1);

namespace Bakery\Settings;

use Bakery\Http\ApiError;

/**
 * Encrypts secret settings (SMTP password) with APP_KEY from .env (sodium secretbox), so the
 * owner can change them in the admin while a database dump alone doesn't reveal them.
 * Stored form: "v1:" . base64(nonce . ciphertext).
 */
final class SecretBox
{
    public function __construct(private readonly string $appKey) {}

    public function available(): bool
    {
        return $this->key() !== null;
    }

    public function encrypt(string $plain): string
    {
        $key = $this->key() ?? throw new ApiError(409, 'app_key_missing', 'Šifrovací klíč APP_KEY chybí v souboru .env, heslo nejde bezpečně uložit.');
        $nonce = random_bytes(SODIUM_CRYPTO_SECRETBOX_NONCEBYTES);

        return 'v1:' . base64_encode($nonce . sodium_crypto_secretbox($plain, $nonce, $key));
    }

    /** Null when the value can't be opened (no key, other key, damaged). */
    public function decrypt(string $stored): ?string
    {
        $key = $this->key();
        if ($key === null || !str_starts_with($stored, 'v1:')) {
            return null;
        }
        $raw = base64_decode(substr($stored, 3), true);
        if ($raw === false || strlen($raw) <= SODIUM_CRYPTO_SECRETBOX_NONCEBYTES) {
            return null;
        }
        $plain = sodium_crypto_secretbox_open(substr($raw, SODIUM_CRYPTO_SECRETBOX_NONCEBYTES), substr($raw, 0, SODIUM_CRYPTO_SECRETBOX_NONCEBYTES), $key);

        return $plain === false ? null : $plain;
    }

    /** APP_KEY is "base64:<32 bytes>" or 64 hex characters. */
    private function key(): ?string
    {
        $value = trim($this->appKey);
        $raw = match (true) {
            str_starts_with($value, 'base64:') => base64_decode(substr($value, 7), true),
            preg_match('/^[0-9a-f]{64}$/i', $value) === 1 => hex2bin($value),
            default => false,
        };

        return is_string($raw) && strlen($raw) === SODIUM_CRYPTO_SECRETBOX_KEYBYTES ? $raw : null;
    }
}
