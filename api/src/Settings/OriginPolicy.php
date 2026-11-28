<?php

declare(strict_types=1);

namespace Bakery\Settings;

use Bakery\Support\Config;
use Bakery\Support\Settings;

/**
 * Which browser origins may call the API, read per request (impact §3.3):
 * - first party: ALLOWED_ORIGINS from .env (dev ports) + the origins of the settings web_url and
 *   admin_url. Same rules as before: double-submit CSRF cookie, admin allowed.
 * - partner: the «Povolené domény» list (settings allowed_origins). CORS on the public,
 *   customer and CSRF endpoints only, never on /admin.
 * - denied: everything else.
 * The settings are only read when the origin isn't already in the .env list.
 */
final class OriginPolicy
{
    public const FIRST_PARTY = 'first_party';
    public const PARTNER = 'partner';
    public const DENIED = 'denied';

    /** @var array{first: list<string>, partner: list<string>}|null */
    private ?array $lists = null;

    /** @param \Closure(): Settings $settings */
    public function __construct(private readonly Config $config, private readonly \Closure $settings) {}

    public function classify(string $origin): string
    {
        $origin = strtolower($origin);
        if (in_array($origin, array_map('strtolower', $this->config->list('ALLOWED_ORIGINS')), true)) {
            return self::FIRST_PARTY;
        }
        $lists = $this->lists();
        if (in_array($origin, $lists['first'], true)) {
            return self::FIRST_PARTY;
        }

        return in_array($origin, $lists['partner'], true) ? self::PARTNER : self::DENIED;
    }

    /** @return array{first: list<string>, partner: list<string>} */
    private function lists(): array
    {
        if ($this->lists === null) {
            $settings = ($this->settings)();
            $first = [];
            foreach (['web_url', 'admin_url'] as $key) {
                $origin = SettingsValidator::originOf($settings->get($key));
                if ($origin !== null) {
                    $first[] = $origin;
                }
            }
            $this->lists = ['first' => $first, 'partner' => SettingsService::list($settings->get('allowed_origins'))];
        }

        return $this->lists;
    }
}
