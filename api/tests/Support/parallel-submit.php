<?php

declare(strict_types=1);

/**
 * Child process of ConcurrencyTest: one guest submit through the whole app, against the
 * test DB, with its own DB connection. Waits for a shared start time so all children hit
 * the API together. Prints {"status": …, "body": …}.
 *
 * Usage: php parallel-submit.php <start unix time float> <frozen UTC "Y-m-d H:i:s"> <body json> [idempotency key]
 */

use Bakery\AppFactory;
use Bakery\Services;
use Bakery\Support\Config;
use Bakery\Support\Database;
use Bakery\Tests\Support\FakeMailer;
use Bakery\Tests\Support\FrozenClock;
use Slim\Psr7\Factory\ServerRequestFactory;

require dirname(__DIR__, 2) . '/vendor/autoload.php';
date_default_timezone_set('Europe/Prague');
ini_set('error_log', '/dev/null');

$args = array_map('strval', (array) ($_SERVER['argv'] ?? []));
[, $start, $now, $body] = $args + [1 => '0', 2 => '', 3 => '{}'];
$key = $args[4] ?? '';
$config = Config::load(dirname(__DIR__, 2))->with([
    'APP_ENV' => 'test',
    'ALLOWED_ORIGINS' => 'http://localhost:5180',
    'WEB_URL' => 'http://localhost:5180',
    'ORDER_LINK_SECRET' => 'test-secret-0123456789-abcdefghijklmnopqrstuvwxyz',
]);
$pdo = Database::connect($config, $config->get('DB_TEST_NAME', 'bakery_test'));
$app = AppFactory::create(new Services($config, $pdo, new FrozenClock($now), new FakeMailer()));

$request = (new ServerRequestFactory())->createServerRequest('POST', 'http://localhost/api/v1/public/reservations', ['REMOTE_ADDR' => '10.0.0.' . getmypid() % 250])
    ->withCookieParams(['bakery_csrf' => 'parallel-csrf-token'])
    ->withHeader('X-CSRF-Token', 'parallel-csrf-token')
    ->withHeader('Content-Type', 'application/json');
if ($key !== '') {
    $request = $request->withHeader('Idempotency-Key', $key);
}
$request->getBody()->write($body);
$request = $request->withParsedBody(json_decode($body, true));

while (microtime(true) < (float) $start) {
    usleep(500);
}
$response = $app->handle($request);
echo json_encode(['status' => $response->getStatusCode(), 'body' => json_decode((string) $response->getBody(), true)]);
