<?php

declare(strict_types=1);

namespace Bakery\Settings;

use Bakery\Audit\AuditLog;
use Bakery\Auth\Permissions as P;
use Bakery\Auth\StaffSession;
use Bakery\Catalog\Media;
use Bakery\Http\ApiError;
use Bakery\Support\Clock;
use Bakery\Support\Database;
use Bakery\Support\Settings;

/**
 * Admin «Nastavení» (Pekárna, Vzhled, E-maily › Odesílání, Propojení s webem): read and save
 * one group at a time, validated against SettingsSchema, audited, in one transaction.
 *
 * @phpstan-import-type Def from SettingsSchema
 */
final class SettingsService
{
    /** Settings key bumped on every save; front ends may use it to refetch. */
    public const VERSION_KEY = 'settings_version';

    /** Who may read/save a group. Pekárna, Vzhled and Propojení are owner-only (web.manage). */
    public const PERMISSION = [
        'bakery' => P::WEB_MANAGE,
        'appearance' => P::WEB_MANAGE,
        'email' => P::SETTINGS_MANAGE,
        'web' => P::WEB_MANAGE,
    ];

    public function __construct(
        private readonly \PDO $pdo,
        private readonly Clock $clock,
        private readonly Settings $settings,
        private readonly SecretBox $secrets,
        private readonly AuditLog $audit,
        private readonly Media $media,
        private readonly ?BrandMedia $brandMedia = null,
    ) {}

    /** @return array{groups: array<string, array<string, mixed>>} */
    public function all(StaffSession $me): array
    {
        $groups = [];
        foreach (SettingsSchema::GROUPS as $group) {
            if (in_array(self::PERMISSION[$group], $me->permissions, true)) {
                $groups[$group] = $this->group($group);
            }
        }

        return ['groups' => $groups];
    }

    /** @return array{values: array<string, mixed>, savedAt: string|null} */
    public function group(string $group): array
    {
        $values = [];
        foreach (SettingsSchema::group($group) as $key => $def) {
            $values[$key] = $this->value($key, $def);
        }
        $keys = array_keys(SettingsSchema::group($group));
        $marks = implode(',', array_fill(0, count($keys), '?'));
        $saved = Database::run($this->pdo, "SELECT MAX(updated_at) FROM settings WHERE `key` IN ({$marks})", $keys)->fetchColumn();

        return ['values' => $values, 'savedAt' => is_string($saved) ? (new \DateTimeImmutable($saved, new \DateTimeZone('UTC')))->format(DATE_ATOM) : null];
    }

    /**
     * Saves the given keys of one group (others stay). Secrets: "" or a missing key = unchanged,
     * null = removed. Media keys are written by their upload endpoints only.
     *
     * @param array<string, mixed> $body {values: {key: value}}
     *
     * @return array{values: array<string, mixed>, savedAt: string|null}
     */
    public function save(string $group, array $body, StaffSession $me, string $ip): array
    {
        $input = $body['values'] ?? null;
        if (!is_array($input) || $input === [] || array_is_list($input)) {
            throw ApiError::validation(['values' => 'Pošlete hodnoty jako {"values": {"klíč": hodnota}}.']);
        }
        $defs = SettingsSchema::group($group);
        $fields = [];
        $changes = [];
        foreach ($input as $key => $value) {
            $key = (string) $key;
            $def = $defs[$key] ?? null;
            if ($def === null) {
                $fields[$key] = 'Neznámé nastavení.';
                continue;
            }
            if ($def['type'] === 'media') {
                $fields[$key] = 'Soubor nahrajte tlačítkem u pole.';
                continue;
            }
            if ($def['type'] === 'secret' && ($value === '' || $value === null)) {
                if ($value === null) {
                    $changes[$key] = '';
                }
                continue;
            }
            try {
                $changes[$key] = SettingsValidator::normalise($def, $value);
            } catch (\InvalidArgumentException $e) {
                $fields[$key] = $e->getMessage();
            }
        }
        $this->checkGroup($group, $changes, $fields);
        if ($fields !== []) {
            throw ApiError::validation($fields);
        }

        Database::transaction($this->pdo, function () use ($group, $changes, $me, $ip): void {
            $now = $this->clock->nowDb();
            $before = [];
            $after = [];
            foreach ($changes as $key => $value) {
                $def = SettingsSchema::get($key);
                \assert($def !== null);
                $old = $this->current($key);
                $isSecret = $def['type'] === 'secret';
                if (!$isSecret && $old === $value) {
                    continue;
                }
                $before[$key] = $isSecret ? ($old === '' ? null : '••••') : $old;
                $after[$key] = $isSecret ? ($value === '' ? null : '••••') : $value;
                $this->settings->set($key, $isSecret && $value !== '' ? $this->secrets->encrypt($value) : $value, $now);
            }
            if ($after !== []) {
                $this->settings->set(self::VERSION_KEY, (string) ($this->settings->int(self::VERSION_KEY, 0) + 1), $now);
                $this->audit->record($me->userId, 'settings.save', 'settings', $group, $before, $after, $ip);
            }
        });
        $this->settings->forget();

        return $this->group($group);
    }

    /**
     * «Vzhled» files (NS06/NS07): stores an uploaded logo or storefront photo, or removes it
     * ($file null). The replaced files are deleted after the change is saved.
     *
     * @param 'logo'|'storefront_photo' $key
     *
     * @return array{values: array<string, mixed>, savedAt: string|null}
     */
    public function saveMedia(string $key, ?string $file, int $size, StaffSession $me, string $ip): array
    {
        if ($this->brandMedia === null) {
            throw new \LogicException('BrandMedia not configured');
        }
        $old = $this->current($key);
        $path = $file === null ? '' : ($key === 'logo' ? $this->brandMedia->logo($file, $size) : $this->brandMedia->storefront($file, $size));
        try {
            Database::transaction($this->pdo, function () use ($key, $old, $path, $me, $ip): void {
                if ($old === $path) {
                    return;
                }
                $now = $this->clock->nowDb();
                $this->settings->set($key, $path, $now);
                $this->settings->set(self::VERSION_KEY, (string) ($this->settings->int(self::VERSION_KEY, 0) + 1), $now);
                $this->audit->record($me->userId, 'settings.save', 'settings', 'appearance', [$key => $old === '' ? null : $old], [$key => $path === '' ? null : $path], $ip);
            });
        } catch (\Throwable $e) {
            if ($path !== '') {
                $this->brandMedia->remove($path);
            }
            throw $e;
        }
        $this->settings->forget();
        if ($old !== '' && $old !== $path) {
            $this->brandMedia->remove($old);
        }

        return $this->group('appearance');
    }

    /**
     * Public brand block of GET /public/settings (only `public` registry keys).
     *
     * @return array<string, mixed>
     */
    public function brand(): array
    {
        $get = fn(string $key): string => $this->current($key);
        $media = fn(string $key): ?array => $get($key) === '' ? null : ['url' => $this->media->url($get($key))];

        return [
            'name' => $get('shop_name'),
            'aboutShort' => $get('about_short'),
            'address' => ['street' => $get('address_street'), 'city' => $get('address_city'), 'zip' => $get('address_zip')],
            'phone' => $get('phone'),
            'contactEmail' => $get('contact_email'),
            'legal' => ['operator' => $get('legal_operator'), 'ico' => $get('legal_ico'), 'dic' => $get('legal_dic'), 'address' => $get('legal_address')],
            'paymentNote' => $get('payment_note'),
            'cancelTerms' => $get('cancel_terms_text'),
            'accent' => $get('brand_accent'),
            'logo' => $media('logo'),
            'storefrontPhoto' => $media('storefront_photo'),
            'storefrontAlt' => $get('storefront_alt'),
            'webUrl' => $get('web_url'),
            'version' => $this->settings->int(self::VERSION_KEY, 0),
        ];
    }

    /** The plain value of a secret setting (null when unset or unreadable). */
    public function secret(string $key): ?string
    {
        $stored = $this->settings->get($key);

        return $stored === '' ? null : $this->secrets->decrypt($stored);
    }

    /**
     * Cross-field rules after the single-field ones.
     *
     * @param array<string, string> $changes
     * @param array<string, string> $fields
     */
    private function checkGroup(string $group, array $changes, array &$fields): void
    {
        $merged = fn(string $key): string => $changes[$key] ?? $this->settings->get($key);
        if ($group === 'email' && $merged('mail_transport') !== 'mail' && $merged('smtp_host') === '' && isset($changes['mail_transport']) && !isset($fields['smtp_host'])) {
            $fields['smtp_host'] = 'Vyplňte server SMTP, nebo zvolte odesílání funkcí mail() hostingu.';
        }
        $sends = $merged('smtp_host') !== '' || $merged('mail_transport') === 'mail';
        if ($group === 'email' && $sends && $merged('mail_from_email') === '' && !isset($fields['mail_from_email'])) {
            $fields['mail_from_email'] = 'Vyplňte e-mail, ze kterého se zprávy odesílají.';
        }
        if ($group === 'web' && $merged('web_mode') !== 'shipped' && $merged('web_url') === '' && !isset($fields['web_url'])) {
            $fields['web_url'] = 'Vyplňte adresu vašeho webu.';
        }
    }

    /** @param Def $def */
    private function value(string $key, array $def): mixed
    {
        $raw = $this->current($key);

        return match ($def['type']) {
            'secret' => ['set' => $raw !== '', 'readable' => $raw === '' || $this->secrets->decrypt($raw) !== null],
            'origins' => self::list($raw),
            'int' => (int) $raw,
            'media' => $raw === '' ? null : $this->mediaValue($raw),
            default => $raw,
        };
    }

    /**
     * Media key for the admin: the file row of «Vzhled» shows its type, size and upload date.
     *
     * @return array{path: string, url: string, bytes: int|null, uploadedAt: string|null}
     */
    private function mediaValue(string $path): array
    {
        $file = $this->media->dir . '/' . $path;
        $exists = !str_contains($path, '..') && is_file($file);
        $mtime = $exists ? filemtime($file) : false;

        return [
            'path' => $path,
            'url' => $this->media->url($path),
            'bytes' => $exists ? (int) filesize($file) : null,
            'uploadedAt' => $mtime === false ? null : (new \DateTimeImmutable('@' . $mtime))->setTimezone(new \DateTimeZone('Europe/Prague'))->format(DATE_ATOM),
        ];
    }

    /** Stored value, else the phase 0 key's, else the registry default. */
    public function current(string $key): string
    {
        $legacy = SettingsSchema::LEGACY[$key] ?? null;

        return $legacy === null ? $this->settings->get($key) : $this->settings->get($key, $this->settings->get($legacy));
    }

    /** @return list<string> */
    public static function list(string $json): array
    {
        $list = json_decode($json, true);

        return is_array($list) ? array_values(array_filter($list, 'is_string')) : [];
    }
}
