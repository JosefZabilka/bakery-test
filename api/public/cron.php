<?php

declare(strict_types=1);

/*
 * Optional cron over HTTP (docs/install-ftp.md). Without it the API runs the same pass after
 * requests (WORKER_AUTO, Support\AutoWorker); a URL cron makes e-mails go out on time even when
 * nobody uses the site:
 *   https://<domain>/api/cron.php?token=<CRON_TOKEN>   every minute
 * One pass of the mail worker (+ expired sessions) and of the export worker, the same as
 * `php bin/mail-worker.php` and `php bin/export-worker.php`. Off (404) without CRON_TOKEN.
 */

use Bakery\Install\Token;
use Bakery\Services;
use Bakery\Support\AutoWorker;
use Bakery\Support\Config;

require dirname(__DIR__) . '/vendor/autoload.php';

$config = Config::load(dirname(__DIR__));
date_default_timezone_set($config->get('APP_TZ', 'Europe/Prague'));
header('Content-Type: text/plain; charset=utf-8');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex, nofollow');

$configured = $config->get('CRON_TOKEN', '');
if (!Token::enabled($configured)) {
    http_response_code(404);
    echo "Not found\n";

    return;
}
$given = (string) ($_SERVER['HTTP_X_CRON_TOKEN'] ?? $_GET['token'] ?? '');
if (!Token::matches($configured, $given)) {
    http_response_code(403);
    echo "Forbidden\n";

    return;
}

ignore_user_abort(true);
@set_time_limit(120);
try {
    $r = AutoWorker::pass(new Services($config));
    printf("ok mail sent %d failed %d; exports done %d failed %d purged %d\n", $r['sent'], $r['failed'], $r['exportsDone'], $r['exportsFailed'], $r['exportsPurged']);
} catch (\Throwable $ex) {
    error_log('cron.php: ' . $ex->getMessage());
    http_response_code(500);
    echo "error\n";
}
