<?php

declare(strict_types=1);

namespace Bakery\Auth;

/**
 * Role → permission map (U03). Phase 1 uses only the owner, but every admin
 * endpoint checks a permission from the start. Seeded into role_permissions.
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
    public const WORKSHOP_USE = 'workshop.use';

    public const ALL = [
        self::RESERVATIONS_VIEW, self::RESERVATIONS_MANAGE,
        self::PRODUCTION_VIEW, self::PRODUCTION_MANAGE,
        self::PRODUCTS_MANAGE, self::PICKUP_MANAGE, self::DELIVERY_MANAGE,
        self::MESSAGES_VIEW, self::USERS_MANAGE, self::WEB_MANAGE,
        self::SETTINGS_MANAGE, self::WORKSHOP_USE,
    ];

    /**
     * @return array<string, array{name: string, locked: bool, permissions: list<string>}>
     */
    public static function roles(): array
    {
        return [
            'majitel' => ['name' => 'Majitel', 'locked' => true, 'permissions' => self::ALL],
            'vedouci' => ['name' => 'Vedoucí prodejny', 'locked' => false, 'permissions' => array_values(array_diff(
                self::ALL,
                [self::USERS_MANAGE, self::WEB_MANAGE, self::WORKSHOP_USE],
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
