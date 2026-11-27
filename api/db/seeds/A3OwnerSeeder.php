<?php

declare(strict_types=1);

use Bakery\Support\Config;
use Bakery\Support\Database;
use Phinx\Seed\AbstractSeed;

/**
 * Owner account from OWNER_EMAIL / OWNER_PASSWORD (.env). With no password set,
 * a random one is generated and printed once. An existing owner is left alone.
 */
final class A3OwnerSeeder extends AbstractSeed
{
    /** @return list<string> */
    public function getDependencies(): array
    {
        return ['A1RolesSeeder'];
    }

    public function run(): void
    {
        $config = Config::load(dirname(__DIR__, 2));
        $email = strtolower(trim($config->get('OWNER_EMAIL', 'majitel@pekarnaulipy.cz')));
        $pdo = $this->getAdapter()->getConnection();
        $exists = $pdo->prepare('SELECT id FROM staff_users WHERE email = ?');
        $exists->execute([$email]);
        if ($exists->fetchColumn() !== false) {
            $this->getOutput()->writeln("Owner {$email} already exists, password unchanged.");

            return;
        }
        $password = $config->get('OWNER_PASSWORD', '');
        if ($password === '') {
            $password = rtrim(strtr(base64_encode(random_bytes(12)), '+/', '-_'), '=');
            $this->getOutput()->writeln("Generated owner password for {$email}: {$password}");
        }
        $roleId = (int) Database::run($pdo, "SELECT id FROM roles WHERE slug = 'majitel'")->fetchColumn();
        $pdo->prepare('INSERT INTO staff_users (email, name, password_hash, role_id, status, created_at)
            VALUES (?, ?, ?, ?, \'active\', UTC_TIMESTAMP())')
            ->execute([$email, $config->get('OWNER_NAME', 'Majitel'), password_hash($password, PASSWORD_ARGON2ID), $roleId]);
        $this->getOutput()->writeln("Owner {$email} created.");
    }
}
