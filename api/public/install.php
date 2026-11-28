<?php

declare(strict_types=1);

/*
 * One-time install / upgrade for shared hosting without a shell (docs/install-ftp.md).
 * Off until api/.env has INSTALL_TOKEN (≥ 20 characters); remove the token again afterwards.
 */

use Bakery\Install\Installer;
use Bakery\Install\InstallResult;
use Bakery\Install\Token;
use Bakery\Support\Config;

require dirname(__DIR__) . '/vendor/autoload.php';

$config = Config::load(dirname(__DIR__));
date_default_timezone_set($config->get('APP_TZ', 'Europe/Prague'));

header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex, nofollow');
header('Referrer-Policy: no-referrer');
header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'");

$e = static fn(string $s): string => htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
$page = static function (string $body): void {
    echo '<!doctype html><html lang="cs"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
    '<title>Instalace</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:46rem;margin:2rem auto;padding:0 1rem;color:#222}',
    'pre{background:#f4f1ea;padding:1rem;overflow:auto;white-space:pre-wrap}.bad{color:#a01818}.ok{color:#166c2e}',
    'input,button{font:inherit;padding:.5rem}label{display:block;margin:.5rem 0}</style></head><body><h1>Instalace</h1>', $body, '</body></html>';
};

$configured = $config->get('INSTALL_TOKEN', '');
if (!Token::enabled($configured)) {
    http_response_code(403);
    $page('<p>Instalátor je vypnutý. Pro instalaci nebo aktualizaci doplňte do souboru <code>api/.env</code> řádek <code>INSTALL_TOKEN=</code> s náhodným řetězcem (aspoň ' . Token::MIN_LENGTH . ' znaků) a stránku načtěte znovu.</p>');

    return;
}

$form = '<form method="post"><label for="token">Instalační klíč (INSTALL_TOKEN z api/.env)</label>'
    . '<input id="token" name="token" type="password" autocomplete="off" required size="40"> <button type="submit">Spustit instalaci</button></form>';

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    $page('<p>Vytvoří tabulky v databázi (nebo doplní nové po aktualizaci) a základní nastavení. Spustit ho znovu je bezpečné.</p>' . $form);

    return;
}

if (!Token::matches($configured, (string) ($_POST['token'] ?? ''))) {
    sleep(2); // slows down guessing
    http_response_code(403);
    $page('<p class="bad">Klíč nesouhlasí s INSTALL_TOKEN v api/.env.</p>' . $form);

    return;
}

$installer = new Installer($config, dirname(__DIR__));
$problems = $installer->problems();
if ($problems !== []) {
    http_response_code(409);
    $list = implode('', array_map(static fn(string $p): string => '<li>' . $e($p) . '</li>', $problems));
    $secrets = implode("\n", array_map(static fn(string $k, string $v): string => "{$k}={$v}", array_keys(Installer::suggestedSecrets()), Installer::suggestedSecrets()));
    $page('<p class="bad">Instalaci zatím nejde spustit:</p><ul>' . $list . '</ul>'
        . '<p>Pokud v api/.env chybí tajné hodnoty, můžete použít tyto nově vygenerované (každé načtení stránky dá jiné):</p><pre>' . $e($secrets) . '</pre>' . $form);

    return;
}

try {
    $result = $installer->run();
} catch (\Throwable $ex) {
    error_log('install.php: ' . $ex->getMessage());
    $result = new InstallResult(false, $ex->getMessage());
}
if (!$result->ok) {
    http_response_code(500);
    $page('<p class="bad">Instalace selhala. Výpis:</p><pre>' . $e($result->output) . '</pre>');

    return;
}
$page('<p class="ok">Hotovo: databáze je připravená.</p>'
    . '<p>Pokud je ve výpisu řádek <q>Generated owner password</q>, opište si heslo majitele hned teď, znovu se nezobrazí. '
    . 'Pak <strong>smažte INSTALL_TOKEN z api/.env</strong> a přihlaste se do <a href="../admin/">administrace</a>.</p><pre>' . $e($result->output) . '</pre>');
