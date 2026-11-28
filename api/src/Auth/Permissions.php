<?php

declare(strict_types=1);

namespace Bakery\Auth;

/**
 * Role → permission map (U03). Every admin endpoint checks a permission. Seeded into
 * role_permissions (RoleSync); the map lives in code, so it is the same everywhere.
 */
final class Permissions
{
    public const RESERVATIONS_VIEW = 'reservations.view';
    public const RESERVATIONS_MANAGE = 'reservations.manage';
    public const PRODUCTION_VIEW = 'production.view';
    public const PRODUCTION_MANAGE = 'production.manage';
    public const PRODUCTS_MANAGE = 'products.manage';
    public const PICKUP_MANAGE = 'pickup.manage';
    public const DELIVERY_MANAGE = 'delivery.manage';
    public const MESSAGES_VIEW = 'messages.view';
    public const USERS_MANAGE = 'users.manage';
    public const WEB_MANAGE = 'web.manage';
    public const SETTINGS_MANAGE = 'settings.manage';
    public const SYSTEM_VIEW = 'system.view';
    public const WORKSHOP_USE = 'workshop.use';
    public const CUSTOMERS_VIEW = 'customers.view';
    public const CUSTOMERS_MANAGE = 'customers.manage';
    public const CUSTOMERS_GDPR = 'customers.gdpr';
    public const STATS_VIEW = 'stats.view';
    public const STATS_EXPORT = 'stats.export';

    public const ALL = [
        self::RESERVATIONS_VIEW, self::RESERVATIONS_MANAGE,
        self::PRODUCTION_VIEW, self::PRODUCTION_MANAGE,
        self::PRODUCTS_MANAGE, self::PICKUP_MANAGE, self::DELIVERY_MANAGE,
        self::MESSAGES_VIEW, self::USERS_MANAGE, self::WEB_MANAGE,
        self::SETTINGS_MANAGE, self::SYSTEM_VIEW, self::WORKSHOP_USE,
        self::CUSTOMERS_VIEW, self::CUSTOMERS_MANAGE, self::CUSTOMERS_GDPR,
        self::STATS_VIEW, self::STATS_EXPORT,
    ];

    /** Czech labels for the U03 table. */
    public const LABELS = [
        self::RESERVATIONS_VIEW => 'Vidí rezervace',
        self::RESERVATIONS_MANAGE => 'Zapisuje, upravuje a ruší rezervace',
        self::PRODUCTION_VIEW => 'Vidí výrobu',
        self::PRODUCTION_MANAGE => 'Plánuje výrobu a dělí velké objednávky',
        self::PRODUCTS_MANAGE => 'Spravuje produkty',
        self::PICKUP_MANAGE => 'Nastavuje časy vyzvednutí',
        self::DELIVERY_MANAGE => 'Nastavuje doručení',
        self::MESSAGES_VIEW => 'Vidí zprávy (odeslané e-maily)',
        self::USERS_MANAGE => 'Spravuje uživatele, role a dílnu',
        self::WEB_MANAGE => 'Upravuje texty webu',
        self::SETTINGS_MANAGE => 'Mění nastavení (e-maily, velké objednávky)',
        self::SYSTEM_VIEW => 'Vidí stav systému',
        self::WORKSHOP_USE => 'Jen aplikace pro dílnu',
        self::CUSTOMERS_VIEW => 'Vidí zákazníky',
        self::CUSTOMERS_MANAGE => 'Blokuje zákazníky a píše poznámky',
        self::CUSTOMERS_GDPR => 'Exportuje, anonymizuje a maže zákazníky (GDPR)',
        self::STATS_VIEW => 'Vidí statistiky objednávek',
        self::STATS_EXPORT => 'Exportuje statistiky',
    ];

    /**
     * Majitel: all, locked. Vedoucí prodejny: all but users + system (and not the workshop
     * device). Prodavač: reservations, phone entry, cancel, messages. Pekař: production.
     * Dílna: only the workshop app.
     *
     * @return array<string, array{name: string, locked: bool, permissions: list<string>}>
     */
    public static function roles(): array
    {
        return [
            'majitel' => ['name' => 'Majitel', 'locked' => true, 'permissions' => self::ALL],
            'vedouci' => ['name' => 'Vedoucí prodejny', 'locked' => false, 'permissions' => array_values(array_diff(
                self::ALL,
                [self::USERS_MANAGE, self::WEB_MANAGE, self::SYSTEM_VIEW, self::WORKSHOP_USE],
            ))],
            'prodavac' => ['name' => 'Prodavač', 'locked' => false, 'permissions' => [
                self::RESERVATIONS_VIEW, self::RESERVATIONS_MANAGE, self::PRODUCTION_VIEW, self::MESSAGES_VIEW,
            ]],
            'pekar' => ['name' => 'Pekař', 'locked' => false, 'permissions' => [
                self::RESERVATIONS_VIEW, self::PRODUCTION_VIEW, self::PRODUCTION_MANAGE,
            ]],
            'dilna' => ['name' => 'Dílna (tablet)', 'locked' => false, 'permissions' => [self::WORKSHOP_USE]],
        ];
    }
}
