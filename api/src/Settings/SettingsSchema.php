<?php

declare(strict_types=1);

namespace Bakery\Settings;

/**
 * Registry of the settings the admin «Nastavení» edits (T-985 spec, impact §2): type, group,
 * visibility and a neutral product default per key. Bakery-specific values come from the
 * seeder or the installer, never from here.
 *
 * Visibility: `public` keys appear in GET /public/settings (brand), `admin` keys only in the
 * admin API, `secret` keys are write-only (stored encrypted, read back as {set: bool}).
 *
 * @phpstan-type Def array{type: string, group: string, visibility: string, default: string, max?: int, required?: bool, values?: list<string>, min?: int, label: string}
 */
final class SettingsSchema
{
    public const GROUPS = ['bakery', 'appearance', 'email', 'web'];

    /** Phase 0 key read when the registry key isn't stored yet (installs migrated before the seed). */
    public const LEGACY = ['address_street' => 'address', 'mail_from_email' => 'sender_email', 'mail_from_name' => 'sender_name'];

    /** @return array<string, Def> */
    public static function all(): array
    {
        return [
            // Pekárna (NS01): Základní údaje, Kontakt a adresa, Provozovatel, Texty pro zákazníky.
            'shop_name' => ['type' => 'string', 'group' => 'bakery', 'visibility' => 'public', 'default' => 'Pekárna', 'max' => 80, 'required' => true, 'label' => 'Název pekárny'],
            'shop_name_genitive' => ['type' => 'string', 'group' => 'bakery', 'visibility' => 'admin', 'default' => '', 'max' => 90, 'label' => 'Název v 2. pádě'],
            'shop_name_locative' => ['type' => 'string', 'group' => 'bakery', 'visibility' => 'admin', 'default' => '', 'max' => 90, 'label' => 'Název v 6. pádě'],
            'about_short' => ['type' => 'text', 'group' => 'bakery', 'visibility' => 'public', 'default' => '', 'max' => 200, 'label' => 'Krátký popis'],
            'address_street' => ['type' => 'string', 'group' => 'bakery', 'visibility' => 'public', 'default' => '', 'max' => 120, 'label' => 'Ulice a číslo'],
            'address_city' => ['type' => 'string', 'group' => 'bakery', 'visibility' => 'public', 'default' => '', 'max' => 80, 'label' => 'Město nebo část'],
            'address_zip' => ['type' => 'zip', 'group' => 'bakery', 'visibility' => 'public', 'default' => '', 'label' => 'PSČ'],
            'phone' => ['type' => 'phone', 'group' => 'bakery', 'visibility' => 'public', 'default' => '', 'label' => 'Telefon'],
            'contact_email' => ['type' => 'email', 'group' => 'bakery', 'visibility' => 'public', 'default' => '', 'label' => 'E-mail pro zákazníky'],
            'legal_operator' => ['type' => 'string', 'group' => 'bakery', 'visibility' => 'public', 'default' => '', 'max' => 120, 'label' => 'Provozovatel'],
            'legal_ico' => ['type' => 'ico', 'group' => 'bakery', 'visibility' => 'public', 'default' => '', 'label' => 'IČO'],
            'legal_dic' => ['type' => 'dic', 'group' => 'bakery', 'visibility' => 'public', 'default' => '', 'label' => 'DIČ'],
            'legal_address' => ['type' => 'string', 'group' => 'bakery', 'visibility' => 'public', 'default' => '', 'max' => 200, 'label' => 'Sídlo'],
            'payment_note' => ['type' => 'string', 'group' => 'bakery', 'visibility' => 'public', 'default' => 'Platíte až při vyzvednutí.', 'max' => 120, 'label' => 'Platba'],
            'cancel_terms_text' => ['type' => 'text', 'group' => 'bakery', 'visibility' => 'public', 'default' => '', 'max' => 1000, 'label' => 'Storno podmínky'],

            // Vzhled (NS06). logo / storefront_photo are media paths written by uploads only.
            'brand_accent' => ['type' => 'color', 'group' => 'appearance', 'visibility' => 'public', 'default' => '#8C4A22', 'label' => 'Barva značky'],
            'logo' => ['type' => 'media', 'group' => 'appearance', 'visibility' => 'public', 'default' => '', 'label' => 'Logo'],
            'storefront_photo' => ['type' => 'media', 'group' => 'appearance', 'visibility' => 'public', 'default' => '', 'label' => 'Fotka prodejny'],
            'storefront_alt' => ['type' => 'string', 'group' => 'appearance', 'visibility' => 'public', 'default' => '', 'max' => 160, 'label' => 'Popis fotky'],

            // E-maily › Odesílání (NS09). The .env MAIL_* values win while MAIL_HOST is set there (dev, tests).
            // mail_transport smtp = the server below (falls back to mail() while it's empty), mail = the hosting's mail().
            'mail_transport' => ['type' => 'enum', 'group' => 'email', 'visibility' => 'admin', 'default' => 'smtp', 'values' => ['smtp', 'mail'], 'label' => 'Způsob odesílání'],
            'smtp_host' => ['type' => 'host', 'group' => 'email', 'visibility' => 'admin', 'default' => '', 'label' => 'Server SMTP'],
            'smtp_port' => ['type' => 'int', 'group' => 'email', 'visibility' => 'admin', 'default' => '587', 'min' => 1, 'max' => 65535, 'label' => 'Port'],
            'smtp_encryption' => ['type' => 'enum', 'group' => 'email', 'visibility' => 'admin', 'default' => 'starttls', 'values' => ['ssl', 'starttls', 'none'], 'label' => 'Zabezpečení'],
            'smtp_user' => ['type' => 'string', 'group' => 'email', 'visibility' => 'admin', 'default' => '', 'max' => 190, 'label' => 'Uživatel'],
            'smtp_password' => ['type' => 'secret', 'group' => 'email', 'visibility' => 'secret', 'default' => '', 'max' => 200, 'label' => 'Heslo'],
            'mail_from_name' => ['type' => 'string', 'group' => 'email', 'visibility' => 'admin', 'default' => '', 'max' => 80, 'label' => 'Jméno odesílatele'],
            'mail_from_email' => ['type' => 'email', 'group' => 'email', 'visibility' => 'admin', 'default' => '', 'label' => 'E-mail odesílatele'],

            // Propojení s webem (NS13).
            'web_mode' => ['type' => 'enum', 'group' => 'web', 'visibility' => 'admin', 'default' => 'shipped', 'values' => ['shipped', 'same_domain', 'other_domain'], 'label' => 'Odkud zákazníci objednávají'],
            'web_url' => ['type' => 'url', 'group' => 'web', 'visibility' => 'public', 'default' => '', 'label' => 'Adresa vašeho webu'],
            'admin_url' => ['type' => 'url', 'group' => 'web', 'visibility' => 'admin', 'default' => '', 'label' => 'Adresa administrace'],
            'order_page_mode' => ['type' => 'enum', 'group' => 'web', 'visibility' => 'admin', 'default' => 'customer_site', 'values' => ['customer_site', 'hosted'], 'label' => 'Odkazy v e-mailech vedou na'],
            'allowed_origins' => ['type' => 'origins', 'group' => 'web', 'visibility' => 'admin', 'default' => '[]', 'label' => 'Povolené domény'],
        ];
    }

    /** @return Def|null */
    public static function get(string $key): ?array
    {
        return self::all()[$key] ?? null;
    }

    /** @return array<string, Def> */
    public static function group(string $group): array
    {
        return array_filter(self::all(), static fn(array $d): bool => $d['group'] === $group);
    }

    public static function default(string $key): ?string
    {
        return self::all()[$key]['default'] ?? null;
    }
}
