<?php

declare(strict_types=1);

/**
 * Child process of ParallelTicksTest: one POST /workshop/ticks through the whole app with the
 * device's cookies and its own DB connection. Waits for a shared start time so all children
 * hit the API together. Prints {"status": …, "body": …}.
 *
 * Usage: php parallel-ticks.php <start unix time float> <frozen UTC "Y-m-d H:i:s"> <cookies json> <body json>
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
[, $start, $now, $cookies, $body] = $args + [1 => '0', 2 => '', 3 => '{}', 4 => '{}'];
$config = Config::load(dirname(__DIR__, 2))->with([
    'APP_ENV' => 'test',
    'ALLOWED_ORIGINS' => 'http://localhost:5181',
    'WEB_URL' => 'http://localhost:5180',
    'ORDER_LINK_SECRET' => 'test-secret-0123456789-abcdefghijklmnopqrstuvwxyz',
    'E04_DELAY_MINUTES' => '2',
]);
$pdo = Database::connect($config, $config->get('DB_TEST_NAME', 'bakery_test'));
$app = AppFactory::create(new Services($config, $pdo, new FrozenClock($now), new FakeMailer()));

/** @var array<string, string> $jar */
$jar = json_decode($cookies, true);
$request = (new ServerRequestFactory())->createServerRequest('POST', 'http://localhost/api/v1/workshop/ticks', ['REMOTE_ADDR' => '10.0.0.9'])
    ->withCookieParams($jar)
    ->withHeader('X-CSRF-Token', $jar['bakery_csrf'] ?? '')
    ->withHeader('Content-Type', 'application/json');
$request->getBody()->write($body);
$request = $request->withParsedBody(json_decode($body, true));

while (microtime(true) < (float) $start) {
    usleep(500);
}
$response = $app->handle($request);
echo json_encode(['status' => $response->getStatusCode(), 'body' => json_decode((string) $response->getBody(), true)]);
