<?php

declare(strict_types=1);

namespace Bakery\Reservations;

use Bakery\Support\Config;

/**
 * Signed guest links /o/{number}?t={token}. Token = key id + HMAC-SHA256 over the
 * reservation id and the order's e-mail (base64url). Nothing is stored: a changed
 * e-mail or a removed key invalidates the link. It grants read + cancel only; the
 * expiry (30 days after pickup) is checked from pickup_date, not from the token.
 */
final class OrderLinks
{
    public const EXPIRES_DAYS_AFTER_PICKUP = 30;

    /** @var array<string, string> key id → secret; the first one signs */
    private array $keys;

    public function __construct(Config $config, private readonly string $webUrl)
    {
        $keys = [];
        $current = $config->get('ORDER_LINK_SECRET', '');
        if (strlen($current) < 32) {
            throw new \RuntimeException('ORDER_LINK_SECRET must be set (at least 32 characters).');
        }
        $keys[$config->get('ORDER_LINK_KEY_ID', '') ?: 'k1'] = $current;
        // Older keys still verify during a rotation: "k0:secret,k-1:secret".
        foreach ($config->list('ORDER_LINK_OLD_SECRETS') as $pair) {
            [$kid, $secret] = array_pad(explode(':', $pair, 2), 2, '');
            if ($kid !== '' && strlen($secret) >= 32) {
                $keys[$kid] ??= $secret;
            }
        }
        $this->keys = $keys;
    }

    public function token(int $reservationId, string $email): string
    {
        $kid = (string) array_key_first($this->keys);

        return $kid . '.' . $this->mac($this->keys[$kid], $reservationId, $email);
    }

    public function verify(string $token, int $reservationId, ?string $email): bool
    {
        if ($email === null || $email === '' || !preg_match('/^([A-Za-z0-9-]{1,16})\.([A-Za-z0-9_-]{43})$/', $token, $m)) {
            return false;
        }
        $secret = $this->keys[$m[1]] ?? null;

        return $secret !== null && hash_equals($this->mac($secret, $reservationId, $email), $m[2]);
    }

    public function orderUrl(int $number, string $token): string
    {
        return rtrim($this->webUrl, '/') . '/o/' . $number . '?t=' . rawurlencode($token);
    }

    /** Same page with the cancel dialog open. */
    public function cancelUrl(int $number, string $token): string
    {
        return $this->orderUrl($number, $token) . '&zrusit=1';
    }

    public function menuUrl(): string
    {
        return rtrim($this->webUrl, '/') . '/nabidka';
    }

    private function mac(string $secret, int $reservationId, string $email): string
    {
        $raw = hash_hmac('sha256', 'order-link:v1|' . $reservationId . '|' . mb_strtolower(trim($email)), $secret, true);

        return rtrim(strtr(base64_encode($raw), '+/', '-_'), '=');
    }
}
