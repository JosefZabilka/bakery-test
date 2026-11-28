<?php

declare(strict_types=1);

use Bakery\Support\Config;

require __DIR__ . '/vendor/autoload.php';

$config = Config::load(__DIR__);
$db = static fn(string $name): array => [
    'adapter' => 'mysql',
    'host' => $config->get('DB_HOST'),
    'port' => (int) $config->get('DB_PORT'),
    'name' => $name,
    'user' => $config->get('DB_USER'),
    'pass' => $config->get('DB_PASS'),
    'charset' => 'utf8mb4',
    'collation' => 'utf8mb4_czech_ci',
];

return [
    'paths' => [
        'migrations' => __DIR__ . '/db/migrations',
        'seeds' => __DIR__ . '/db/seeds',
    ],
    'environments' => [
        'default_migration_table' => 'migrations',
        'default_environment' => 'dev',
        'dev' => $db($config->get('DB_NAME')),
        'test' => $db($config->get('DB_TEST_NAME', 'bakery_test')),
    ],
    'version_order' => 'creation',
    // Phinx 0.16 makes columns NULL unless told otherwise. Our migrations mark nullable
    // columns with 'null' => true, so everything else is NOT NULL (MySQL also rejects
    // nullable primary-key parts, which MariaDB silently turned NOT NULL).
    'feature_flags' => ['column_null_default' => false],
];
