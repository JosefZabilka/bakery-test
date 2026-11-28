<?php

declare(strict_types=1);

/*
 * Builds queued exports (GDPR ZIP, orders XLSX/CSV) into EXPORT_DIR and deletes expired ones.
 *   php bin/export-worker.php          one pass (cron every minute on hosting)
 *   php bin/export-worker.php --loop   keeps running, a pass every 10 s (local dev service)
 */

use Bakery\Services;
use Bakery\Support\Config;

require dirname(__DIR__) . '/vendor/autoload.php';

$config = Config::load(dirname(__DIR__));
date_default_timezone_set($config->get('APP_TZ', 'Europe/Prague'));
$loop = in_array('--loop', $_SERVER['argv'] ?? [], true);
$stop = false;
if ($loop && function_exists('pcntl_signal')) {
    pcntl_async_signals(true);
    pcntl_signal(SIGTERM, static function () use (&$stop): void {
        $stop = true;
    });
    pcntl_signal(SIGINT, static function () use (&$stop): void {
        $stop = true;
    });
}

do {
    try {
        $services = new Services($config);
        $result = $services->exportWorker()->runOnce();
        if ($result['done'] + $result['failed'] + $result['purged'] > 0) {
            fwrite(STDOUT, sprintf("[%s] done %d, failed %d, purged %d\n", date('c'), $result['done'], $result['failed'], $result['purged']));
        }
    } catch (\Throwable $e) {
        fwrite(STDERR, sprintf("[%s] worker error: %s\n", date('c'), $e->getMessage()));
        if (!$loop) {
            exit(1);
        }
    }
    for ($i = 0; $loop && !$stop && $i < 10; $i++) {
        sleep(1);
    }
} while ($loop && !$stop);
