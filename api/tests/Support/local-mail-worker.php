<?php

declare(strict_types=1);

/**
 * Child process of LocalMailTransportTest: one mail-worker pass with the real PHPMailer
 * transport and no SMTP (MAIL_HOST empty), against the test DB. The parent sets php.ini
 * sendmail_path / disable_functions with -d. Prints {"sent": n, "failed": n}.
 *
 * Usage: php -d sendmail_path=… local-mail-worker.php [MAIL_LOCAL_METHOD]
 */

use Bakery\Services;
use Bakery\Support\Config;
use Bakery\Support\Database;

require dirname(__DIR__, 2) . '/vendor/autoload.php';
date_default_timezone_set('Europe/Prague');

$config = Config::load(dirname(__DIR__, 2))->with([
    'APP_ENV' => 'test',
    'MAIL_HOST' => '',
    'MAIL_FROM' => '',
    'MAIL_FROM_NAME' => '',
    'MAIL_LOCAL_METHOD' => (string) ($_SERVER['argv'][1] ?? ''),
]);
$pdo = Database::connect($config, $config->get('DB_TEST_NAME', 'bakery_test'));
echo json_encode((new Services($config, $pdo))->mailWorker()->runOnce());
