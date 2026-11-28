<?php

declare(strict_types=1);

namespace Bakery\Support;

use Bakery\Settings\SettingsSchema;

/** Key/value shop settings (name, address, phone, sender…). */
final class Settings
{
    /** @var array<string, string>|null */
    private ?array $cache = null;

    public function __construct(private readonly \PDO $pdo) {}

    /** The stored value, else $default, else the registry's product default, else "". */
    public function get(string $key, ?string $default = null): string
    {
        if ($this->cache === null) {
            $this->cache = array_map('strval', Database::run($this->pdo, 'SELECT `key`, `value` FROM settings')->fetchAll(\PDO::FETCH_KEY_PAIR));
        }

        return $this->cache[$key] ?? $default ?? SettingsSchema::default($key) ?? '';
    }

    /** @return array{shopName: string, address: string, phone: string, webUrl: string} */
    public function shop(): array
    {
        return [
            'shopName' => $this->get('shop_name'),
            // address_street is the registry key; phase 0 installs only have `address`.
            'address' => $this->get('address_street', $this->get('address')),
            'phone' => $this->get('phone'),
            'webUrl' => $this->get('web_url'),
        ];
    }

    /**
     * shop() plus the brand colour, for EmailLayout (kept out of shop(): that one is public JSON).
     *
     * @return array{shopName: string, address: string, phone: string, webUrl: string, accent: string}
     */
    public function emailShop(): array
    {
        return $this->shop() + ['accent' => $this->get('brand_accent')];
    }

    /**
     * Declined shop name for Czech copy ("na webu Pekárny U Mostu", "v Pekárně U Mostu"); a short
     * one-letter word in the name is bound to the next one with a no-break space. Without the
     * declined forms (Nastavení › Pekárna) the plain name stands in.
     *
     * @return array{genitive: string, locative: string}
     */
    public function shopNameForms(): array
    {
        $bind = static fn(string $s): string => (string) preg_replace('/(?<=^|\s)([AIKOSUVZaikosuvz]) /u', "\$1\u{00A0}", $s);

        $name = $this->get('shop_name');
        $form = fn(string $key): string => $bind(trim($this->get($key)) !== '' ? $this->get($key) : $name);

        return [
            'genitive' => $form('shop_name_genitive'),
            'locative' => $form('shop_name_locative'),
        ];
    }

    public function int(string $key, int $default): int
    {
        $value = $this->get($key, (string) $default);

        return is_numeric($value) ? (int) $value : $default;
    }

    public function bool(string $key, bool $default): bool
    {
        $value = $this->get($key, $default ? '1' : '0');

        return in_array($value, ['1', 'true', 'yes'], true);
    }

    /** Upsert; call inside the transaction of the change. */
    public function set(string $key, string $value, string $nowDb): void
    {
        Database::run($this->pdo, 'INSERT INTO settings (`key`, `value`, updated_at) VALUES (?, ?, ?) AS new
            ON DUPLICATE KEY UPDATE `value` = new.`value`, updated_at = new.updated_at', [$key, $value, $nowDb]);
        $this->cache = null;
    }

    public function forget(): void
    {
        $this->cache = null;
    }
}
