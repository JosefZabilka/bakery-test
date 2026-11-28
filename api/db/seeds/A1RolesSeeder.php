<?php

declare(strict_types=1);

use Bakery\Auth\RoleSync;
use Phinx\Seed\AbstractSeed;

/** Roles and their permissions (idempotent: re-running syncs the map). */
final class A1RolesSeeder extends AbstractSeed
{
    public function run(): void
    {
        $pdo = $this->getAdapter()->getConnection();
        RoleSync::run($pdo);
    }
}
