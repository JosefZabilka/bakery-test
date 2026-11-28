<?php

declare(strict_types=1);

use Bakery\AppFactory;
use Bakery\Services;
use Bakery\Support\AutoWorker;
use Bakery\Support\Config;

require dirname(__DIR__) . '/vendor/autoload.php';

// PHP built-in server: let it serve real files (none yet) as they are.
if (PHP_SAPI === 'cli-server' && is_file(__DIR__ . parse_url((string) $_SERVER['REQUEST_URI'], PHP_URL_PATH))) {
    return false;
}

$config = Config::load(dirname(__DIR__));
$services = new Services($config);
AppFactory::create($services)->run();

// Hosting without cron (WORKER_AUTO=1): e-mails and exports go out after responses.
(new AutoWorker($config, dirname(__DIR__) . '/var/auto-worker.stamp', static fn(): Services => $services))->afterResponse();
