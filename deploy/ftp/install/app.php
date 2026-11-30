<?php

declare(strict_types=1);

/*
 * One-time browser install (docs/install-ftp.md), logic in api/src/Install/Installer.php:
 *   1. server checks, 2. form (database + owner account), 3. writes api/.env, creates the tables,
 *   seeds, creates the owner and locks itself (api/var/install.lock).
 * Locked: nothing to do, or (after uploading a newer package) new migrations after the owner signs in.
 */

use Bakery\Install\Installer;

$root = dirname(__DIR__);
$apiDir = $root . '/api';

header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex, nofollow');
header('Referrer-Policy: no-referrer');
header('X-Content-Type-Options: nosniff');
header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");

$e = static fn(string $s): string => htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
$page = static function (string $title, string $body, int $status = 200): void {
    http_response_code($status);
    echo '<!doctype html><html lang="cs"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
    '<meta name="robots" content="noindex"><title>', htmlspecialchars($title), ' – instalace</title><style>',
    'body{font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;color:#2b211b;background:#faf6ef;margin:0}',
    'main{max-width:40rem;margin:0 auto;padding:2rem 1rem 4rem}h1{font-size:1.6rem;margin:0 0 1rem}h2{font-size:1.15rem;margin:2rem 0 .5rem}',
    'fieldset{border:1px solid #e2d8c8;border-radius:8px;background:#fff;padding:1rem 1.25rem;margin:0 0 1.25rem}legend{font-weight:600;padding:0 .25rem}',
    'label{display:block;font-weight:600;margin:.9rem 0 .25rem}.hint{display:block;font-weight:400;color:#6b5d50;font-size:.9rem}',
    'input{font:inherit;width:100%;box-sizing:border-box;padding:.6rem .7rem;border:1px solid #b9ab98;border-radius:6px;background:#fff}',
    'input:focus,button:focus,a:focus{outline:3px solid #c98a4d;outline-offset:2px}input[aria-invalid=true]{border-color:#a01818}',
    '.err{color:#a01818;font-size:.9rem;margin:.25rem 0 0}.row{display:flex;gap:1rem}.row>div{flex:1}.row>div.port{flex:0 0 7rem}',
    'button{font:inherit;font-weight:600;color:#fff;background:#8c4a22;border:0;border-radius:6px;padding:.75rem 1.5rem;cursor:pointer}',
    'ul.checks{list-style:none;padding:0;margin:0}ul.checks li{padding:.5rem 0;border-bottom:1px solid #eee5d8}',
    '.ok{color:#166c2e}.bad{color:#a01818}.warn{color:#8a5a00}.box{background:#fff;border:1px solid #e2d8c8;border-radius:8px;padding:1rem 1.25rem}',
    '.alert{border-left:4px solid #a01818;background:#fff;padding:.75rem 1rem;margin:0 0 1rem}',
    'code{background:#f1e9dc;padding:.1rem .3rem;border-radius:4px;word-break:break-all}pre{background:#f1e9dc;padding:1rem;overflow:auto;font-size:.85rem;white-space:pre-wrap}',
    'a{color:#8c4a22}</style></head><body><main>', $body, '</main></body></html>';
};

if (!is_file($apiDir . '/vendor/autoload.php')) {
    $page('Chybí soubory', '<h1>Chybí soubory aplikace</h1><p>Složka <code>api/vendor/</code> se nenahrála. Nahrajte znovu celý obsah složky <code>www/</code> z balíčku.</p>', 500);

    return;
}
require $apiDir . '/vendor/autoload.php';

$installer = new Installer($apiDir, $root . '/media');
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || strtolower((string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https';
$host = (string) ($_SERVER['HTTP_HOST'] ?? 'localhost');
$here = ($https ? 'https' : 'http') . '://' . $host;

// Forms only from this page: a POST from another site must not install or upgrade anything.
if ($method === 'POST') {
    $origin = (string) ($_SERVER['HTTP_ORIGIN'] ?? '');
    if ($origin !== '' && $origin !== 'null' && strtolower((string) parse_url($origin, PHP_URL_HOST) . (parse_url($origin, PHP_URL_PORT) ? ':' . parse_url($origin, PHP_URL_PORT) : '')) !== strtolower($host)) {
        $page('Odmítnuto', '<h1>Odmítnuto</h1><p>Formulář přišel z jiné adresy.</p>', 403);

        return;
    }
}

$deleteNote = '<p><strong>Teď přes FTP smažte složku <code>install/</code></strong> (je zamčená, ale na webu nemá co dělat).</p>';

if ($installer->isLocked()) {
    try {
        $pending = $installer->pendingMigrations();
    } catch (\Throwable $ex) {
        error_log('install: ' . $ex->getMessage());
        $pending = 0;
    }
    if ($pending === 0) {
        $page('Hotovo', '<h1>Instalace je hotová</h1><p>Instalátor je zamčený a nic nového k doplnění není.</p>' . $deleteNote
            . '<p><a href="/admin/">Přejít do administrace</a></p>', 403);

        return;
    }
    $upgradeForm = static fn(string $error = '', string $email = ''): string => '<h1>Aktualizace databáze</h1>'
        . '<p>Nahraná verze přináší ' . $pending . ' změn(y) databáze. Data, nabídka ani nastavení se nepřepíšou. Potvrďte to přihlášením majitele.</p>'
        . ($error !== '' ? '<p class="alert" role="alert">' . $error . '</p>' : '')
        . '<form method="post" class="box"><input type="hidden" name="action" value="upgrade">'
        . '<label for="email">E-mail majitele</label><input id="email" name="email" type="email" autocomplete="username" required value="' . htmlspecialchars($email) . '">'
        . '<label for="password">Heslo</label><input id="password" name="password" type="password" autocomplete="current-password" required>'
        . '<p><button type="submit">Aktualizovat databázi</button></p></form>';
    if ($method !== 'POST' || ($_POST['action'] ?? '') !== 'upgrade') {
        $page('Aktualizace', $upgradeForm());

        return;
    }
    $email = (string) ($_POST['email'] ?? '');
    if (!$installer->isOwner($email, (string) ($_POST['password'] ?? ''))) {
        sleep(2); // slows down guessing
        $page('Aktualizace', $upgradeForm('E-mail nebo heslo nesouhlasí s účtem majitele.', $email), 403);

        return;
    }
    $result = $installer->upgrade();
    if (!$result->ok) {
        $page('Chyba', '<h1>Aktualizace selhala</h1><p>Nic dalšího se nezměnilo. Výpis pro správce:</p><pre>' . $e($result->output) . '</pre>', 500);

        return;
    }
    $page('Hotovo', '<h1>Databáze je aktualizovaná</h1>' . $deleteNote . '<p><a href="/admin/">Přejít do administrace</a></p>');

    return;
}

$checks = $installer->requirements();
$path = (string) parse_url((string) ($_SERVER['REQUEST_URI'] ?? '/install/'), PHP_URL_PATH);
$checks[] = [
    'label' => 'Aplikace v kořeni domény',
    'ok' => str_starts_with($path, '/install'),
    'detail' => str_starts_with($path, '/install') ? 'V pořádku.' : 'Obsah složky www/ patří přímo do kořene webu (instalátor je na ' . $path . ').',
];
$checksHtml = '<ul class="checks">' . implode('', array_map(
    static fn(array $c): string => '<li><span class="' . ($c['ok'] ? 'ok">✓' : (($c['optional'] ?? false) ? 'warn">!' : 'bad">✗')) . '</span> <strong>' . $e($c['label']) . '</strong><br><span class="hint">' . $e($c['detail']) . '</span></li>',
    $checks,
)) . '</ul>';

if (!Installer::allOk($checks)) {
    $page('Kontrola serveru', '<h1>Instalace pekárny</h1><p class="alert" role="alert">Hosting zatím nesplňuje všechno, co aplikace potřebuje. Opravte body označené ✗ a stránku načtěte znovu.</p>' . $checksHtml, 500);

    return;
}

$fields = ['systemUrl', 'webUrl', 'dbHost', 'dbPort', 'dbName', 'dbUser', 'dbPass', 'ownerName', 'ownerEmail', 'ownerPassword', 'ownerPassword2'];
$in = array_fill_keys($fields, '');
$in['systemUrl'] = $here;
$in['webUrl'] = $here;
$in['dbHost'] = 'localhost';
$in['dbPort'] = '3306';
$errors = [];
$alert = '';

if ($method === 'POST' && ($_POST['action'] ?? '') === 'install') {
    foreach ($fields as $f) {
        $in[$f] = is_string($_POST[$f] ?? null) ? $_POST[$f] : '';
    }
    $errors = Installer::validate($in);
    if ($errors === []) {
        $problem = Installer::databaseProblem($in);
        if ($problem !== null) {
            $errors['dbHost'] = $problem;
        }
    }
    if ($errors === []) {
        $result = $installer->install($in);
        if ($result->ok) {
            $system = (string) Installer::normalizeUrl(Installer::systemInput($in));
            $web = (string) Installer::normalizeUrl($in['webUrl']);
            $page('Hotovo', '<h1>Hotovo, pekárna je nainstalovaná</h1>'
                . '<p class="ok">Databáze je připravená, účet majitele <strong>' . $e(strtolower(trim($in['ownerEmail']))) . '</strong> je založený a instalátor se zamkl.</p>'
                . $deleteNote
                . '<h2>Co dál</h2><ol>'
                . ($web === $system
                    ? '<li>Nahrajte web pro zákazníky (obsah složky <code>www/</code> z <code>bakery-website.zip</code>) do stejné složky.</li>'
                    : '<li>Nahrajte web pro zákazníky (obsah složky <code>www/</code> z <code>bakery-website.zip</code>) na <code>' . $e($web) . '</code> a v jeho souboru <code>config.js</code> vyplňte <code>apiUrl: \'' . $e($system) . '\'</code>.</li>')
                . '<li>Přihlaste se do <a href="' . $e($system) . '/admin/">administrace</a>.</li>'
                . '<li>V Nastavení vyplňte údaje pekárny. E-maily zákazníkům zatím odchází funkcí mail() hostingu z adresy <code>' . $e(Installer::senderFor($web)) . '</code>'
                . ' (změníte ji v Nastavení › E-maily › Odesílání, kde je i zkušební e-mail). Spolehlivější doručení dá server SMTP k vaší e-mailové schránce; adresa odesílatele má být na vaší doméně a doména mít záznam SPF, který hosting povoluje.</li>'
                . '<li>Ukázkovou nabídku v Produktech upravte nebo smažte.</li></ol>'
                . '<p class="hint">E-maily a exporty se odesílají samy při používání webu, cron není potřeba.</p>');

            return;
        }
        $alert = 'Instalace se nedokončila: ' . $e(mb_substr($result->output, 0, 2000)) . '. Opravte to a odešlete formulář znovu (je to bezpečné).';
    } else {
        $alert = 'Formulář má chyby, opravte prosím označená pole.';
    }
}

$field = static function (string $name, string $label, string $type, string $autocomplete, string $hint = '') use ($in, $errors, $e): string {
    $error = $errors[$name] ?? '';
    $described = trim(($hint !== '' ? "{$name}-hint " : '') . ($error !== '' ? "{$name}-err" : ''));
    $value = str_starts_with($type, 'password') ? '' : $in[$name];

    return '<div><label for="' . $name . '">' . $e($label) . ($hint !== '' ? '<span class="hint" id="' . $name . '-hint">' . $e($hint) . '</span>' : '') . '</label>'
        . '<input id="' . $name . '" name="' . $name . '" type="' . ($type === 'password-new' ? 'password' : $type) . '" autocomplete="' . $autocomplete . '"'
        . ($name !== 'dbPass' ? ' required' : '') . ' value="' . $e($value) . '"'
        . ($error !== '' ? ' aria-invalid="true"' : '') . ($described !== '' ? ' aria-describedby="' . $described . '"' : '') . '>'
        . ($error !== '' ? '<p class="err" id="' . $name . '-err">' . $e($error) . '</p>' : '') . '</div>';
};

$page('Instalace', '<h1>Instalace pekárny</h1>'
    . ($alert !== '' ? '<p class="alert" role="alert">' . $alert . '</p>' : '')
    . '<details' . ($method === 'POST' ? '' : ' open') . '><summary>Kontrola serveru: ' . (in_array(false, array_column($checks, 'ok'), true) ? 'vše potřebné v pořádku, jedno upozornění' : 'vše v pořádku') . '</summary>' . $checksHtml . '</details>'
    . '<form method="post" novalidate><input type="hidden" name="action" value="install">'
    . '<fieldset><legend>Adresy</legend>'
    . $field('systemUrl', 'Adresa systému', 'url', 'url', 'Doména, na kterou nahráváte tento balíček (administrace a API), s https://.')
    . $field('webUrl', 'Adresa webu pro zákazníky', 'url', 'url', 'Kde poběží web z bakery-website.zip. Na stejné doméně jako systém nechte stejnou adresu, jinak třeba https://pekarna.cz pro systém na https://system.pekarna.cz.')
    . '</fieldset>'
    . '<fieldset><legend>Databáze MySQL nebo MariaDB</legend><p class="hint">Údaje k databázi, kterou jste založili v administraci hostingu.</p>'
    . '<div class="row"><div>' . $field('dbHost', 'Server', 'text', 'off') . '</div><div class="port">' . $field('dbPort', 'Port', 'text', 'off') . '</div></div>'
    . $field('dbName', 'Název databáze', 'text', 'off') . $field('dbUser', 'Uživatel', 'text', 'off') . $field('dbPass', 'Heslo k databázi', 'password', 'off')
    . '</fieldset><fieldset><legend>Účet majitele</legend><p class="hint">S ním se přihlásíte do administrace.</p>'
    . $field('ownerName', 'Jméno', 'text', 'name') . $field('ownerEmail', 'E-mail', 'email', 'username')
    . $field('ownerPassword', 'Heslo', 'password-new', 'new-password', 'Aspoň ' . Installer::MIN_PASSWORD . ' znaků.')
    . $field('ownerPassword2', 'Heslo znovu', 'password-new', 'new-password')
    . '</fieldset><p><button type="submit">Nainstalovat</button></p><p class="hint">Trvá to kolem půl minuty. Stránku mezitím nezavírejte.</p></form>', $errors === [] ? 200 : 422);
