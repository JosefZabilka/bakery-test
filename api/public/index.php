<?php

declare(strict_types=1);

use Bakery\AppFactory;
use Bakery\Services;
use Bakery\Support\Config;

require dirname(__DIR__) . '/vendor/autoload.php';

// PHP built-in server: let it serve real files (none yet) as they are.
if (PHP_SAPI === 'cli-server' && is_file(__DIR__ . parse_url((string) $_SERVER['REQUEST_URI'], PHP_URL_PATH))) {
    return false;
}

$services = new Services(Config::load(dirname(__DIR__)));
AppFactory::create($services)->run();
