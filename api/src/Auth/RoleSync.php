<?php

declare(strict_types=1);

namespace Bakery\Auth;

/** Writes the role → permission map of Permissions::roles() into the DB (idempotent). */
final class RoleSync
{
    public static function run(\PDO $pdo): void
    {
        $sort = 0;
        foreach (Permissions::roles() as $slug => $role) {
            $pdo->prepare('INSERT INTO roles (slug, name, locked, sort) VALUES (?, ?, ?, ?) AS new
                ON DUPLICATE KEY UPDATE name = new.name, locked = new.locked, sort = new.sort')
                ->execute([$slug, $role['name'], (int) $role['locked'], $sort++]);
            $find = $pdo->prepare('SELECT id FROM roles WHERE slug = ?');
            $find->execute([$slug]);
            $id = (int) $find->fetchColumn();
            $pdo->prepare('DELETE FROM role_permissions WHERE role_id = ?')->execute([$id]);
            $insert = $pdo->prepare('INSERT INTO role_permissions (role_id, permission) VALUES (?, ?)');
            foreach ($role['permissions'] as $permission) {
                $insert->execute([$id, $permission]);
            }
        }
    }
}
