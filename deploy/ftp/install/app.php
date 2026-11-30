<?php

declare(strict_types=1);

/*
 * One-time browser install (docs/install-ftp.md), logic in api/src/Install/Installer.php:
 *   1. server checks, 2. form (database + owner account), 3. writes api/.env, creates the tables,
 *   seeds, creates the owner and locks itself (api/var/install.lock).
 * Locked: nothing to do, or (after uploading a newer package) new migrations after the owner signs in.
 * Markup: view.php + style.css (Preloaf, Figma page "Preloaf – instalátor").
 */

use Bakery\Install\Installer;
use Bakery\InstallPage\View;

require __DIR__ . '/view.php';

$root = dirname(__DIR__);
$apiDir = $root . '/api';

header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex, nofollow');
header('Referrer-Policy: no-referrer');
header('X-Content-Type-Options: nosniff');
header('Content-Security-Policy: ' . View::csp());

$e = View::e(...);
$page = static function (string $title, string $main, int $status = 200, bool $script = false): void {
    http_response_code($status);
    echo View::page($title, $main, $script);
};
$path = (string) parse_url((string) ($_SERVER['REQUEST_URI'] ?? '/install/'), PHP_URL_PATH);
$again = static fn(string $label = 'Zkontrolovat znovu'): string => '<div class="actions">' . View::link($path !== '' ? $path : '/install/', $label, 'secondary') . '</div>';

if (!is_file($apiDir . '/vendor/autoload.php')) {
    $page('Chybí soubory', View::status('danger', 'Chybí soubory aplikace', 'Složka <code>api/vendor/</code> se nenahrála. Nahrajte znovu celý obsah složky <code>www/</code> z&nbsp;balíčku a&nbsp;stránku načtěte znovu.', $again()), 500);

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
        $page('Odmítnuto', View::status('danger', 'Odmítnuto', 'Formulář přišel z&nbsp;jiné adresy, proto se nic nenainstalovalo. Otevřete instalátor přímo na adrese svého webu a&nbsp;odešlete ho znovu.',
            '<div class="actions">' . View::link('/install/', 'Otevřít instalátor', 'secondary') . '</div>'), 403);

        return;
    }
}

$deleteNote = View::alert('warning', 'Teď přes FTP smažte složku install/', 'Je zamčená, ale na webu nemá co dělat.');
$toAdmin = static fn(string $href): string => '<div class="actions">' . View::link($href, 'Přejít do administrace', 'primary', 'arrow_forward') . '</div>';

if ($installer->isLocked()) {
    try {
        $pending = $installer->pendingMigrations();
    } catch (\Throwable $ex) {
        error_log('install: ' . $ex->getMessage());
        $pending = 0;
    }
    if ($pending === 0) {
        $page('Instalace je hotová', View::status('success', 'Instalace je hotová', 'Instalátor je zamčený a&nbsp;nic nového k&nbsp;doplnění není.', $deleteNote . $toAdmin('/admin/')), 403);

        return;
    }
    $upgradeForm = static fn(string $error = '', string $email = ''): string => View::title('Aktualizace databáze',
        'Nahraná verze přináší ' . View::changes($pending) . ' databáze. Data, nabídka ani nastavení se nepřepíšou. Potvrďte to přihlášením majitele.')
        . ($error !== '' ? View::alert('danger', $error, 'Zkontrolujte je a&nbsp;zkuste to znovu.', true) : '')
        . '<form method="post" class="card"><input type="hidden" name="action" value="upgrade">'
        . View::field(['email' => $email], [], 'email', 'E-mail majitele', 'email', 'username')
        . View::field([], [], 'password', 'Heslo', 'password', 'current-password')
        . '<div class="actions">' . View::button('Aktualizovat databázi') . '</div></form>';
    if ($method !== 'POST' || ($_POST['action'] ?? '') !== 'upgrade') {
        $page('Aktualizace databáze', $upgradeForm());

        return;
    }
    $email = (string) ($_POST['email'] ?? '');
    if (!$installer->isOwner($email, (string) ($_POST['password'] ?? ''))) {
        sleep(2); // slows down guessing
        $page('Aktualizace databáze', $upgradeForm('E-mail nebo heslo nesouhlasí s&nbsp;účtem majitele', $email), 403);

        return;
    }
    $result = $installer->upgrade();
    if (!$result->ok) {
        $page('Aktualizace selhala', View::status('danger', 'Aktualizace selhala', 'Nic dalšího se nezměnilo. Výpis pošlete tomu, kdo vám systém spravuje.',
            View::code($result->output) . '<div class="actions">' . View::link('/install/', 'Zkusit znovu', 'secondary') . '</div>'), 500);

        return;
    }
    $page('Databáze je aktualizovaná', View::status('success', 'Databáze je aktualizovaná', 'Nové změny jsou v&nbsp;databázi. Data, nabídka i&nbsp;nastavení zůstaly, jak byly.', $deleteNote . $toAdmin('/admin/')));

    return;
}

$checks = $installer->requirements();
$checks[] = [
    'label' => 'Aplikace v kořeni domény',
    'ok' => str_starts_with($path, '/install'),
    'detail' => str_starts_with($path, '/install') ? 'V pořádku.' : 'Obsah složky www/ patří přímo do kořene webu (instalátor je na ' . $path . ').',
];

if (!Installer::allOk($checks)) {
    $page('Kontrola serveru', View::title('Instalace pekárny')
        . View::alert('danger', 'Hosting zatím nesplňuje všechno, co aplikace potřebuje', 'Opravte body označené křížkem a&nbsp;stránku načtěte znovu.', true)
        . View::card('', 'Kontrola serveru', '', View::checks($checks), 'checks-title')
        . $again(), 500);

    return;
}

$fields = ['systemUrl', 'webUrl', 'dbHost', 'dbPort', 'dbName', 'dbUser', 'dbPass', 'ownerName', 'ownerEmail', 'ownerPassword', 'ownerPassword2'];
$in = array_fill_keys($fields, '');
$in['systemUrl'] = $here;
$in['webUrl'] = $here;
$in['dbHost'] = 'localhost';
$in['dbPort'] = '3306';
$errors = [];
$dbProblem = null;
$alert = '';

if ($method === 'POST' && ($_POST['action'] ?? '') === 'install') {
    foreach ($fields as $f) {
        $in[$f] = is_string($_POST[$f] ?? null) ? $_POST[$f] : '';
    }
    $errors = Installer::validate($in);
    if ($errors === []) {
        $dbProblem = Installer::databaseProblem($in);
    }
    if ($errors === [] && $dbProblem === null) {
        $result = $installer->install($in);
        if ($result->ok) {
            $system = (string) Installer::normalizeUrl(Installer::systemInput($in));
            $web = (string) Installer::normalizeUrl($in['webUrl']);
            $page('Hotovo', View::status('success', 'Hotovo, pekárna je nainstalovaná',
                'Databáze je připravená, účet majitele <strong>' . $e(strtolower(trim($in['ownerEmail']))) . '</strong> je založený a&nbsp;instalátor se zamkl.',
                $deleteNote
                . View::next([
                    $web === $system
                        ? 'Nahrajte web pro zákazníky (obsah složky <code>www/</code> z&nbsp;<code>bakery-website.zip</code>) do stejné složky.'
                        : 'Nahrajte web pro zákazníky (obsah složky <code>www/</code> z&nbsp;<code>bakery-website.zip</code>) na <code class="long">' . $e($web) . '</code> a&nbsp;v&nbsp;jeho souboru <code>config.js</code> vyplňte <code class="long">apiUrl: \'' . $e($system) . '\'</code>.',
                    'Přihlaste se do <a href="' . $e($system) . '/admin/">administrace</a>.',
                    'V&nbsp;Nastavení vyplňte údaje pekárny. E-maily zákazníkům zatím odchází funkcí mail() hostingu z&nbsp;adresy <code class="long">' . $e(Installer::senderFor($web)) . '</code>'
                        . ' (změníte ji v&nbsp;Nastavení › E-maily › Odesílání, kde je i&nbsp;zkušební e-mail). Spolehlivější doručení dá server SMTP k&nbsp;vaší e-mailové schránce; adresa odesílatele má být na vaší doméně a&nbsp;doména mít záznam SPF, který hosting povoluje.',
                    'Ukázkovou nabídku v&nbsp;Produktech upravte nebo smažte.',
                ])
                . $toAdmin($system . '/admin/')
                . '<p class="note">E-maily a&nbsp;exporty se odesílají samy při používání webu, cron není potřeba.</p>'));

            return;
        }
        $alert = View::alert('danger', 'Instalace se nedokončila', 'Opravte příčinu podle výpisu a&nbsp;odešlete formulář znovu. Je to bezpečné, nic se nezdvojí. Hesla vyplňte znovu.', true)
            . View::code(mb_substr($result->output, 0, 2000));
    } elseif ($errors !== []) {
        $alert = View::alert('danger', 'Formulář má chyby', 'Opravte prosím označená pole. Hesla z&nbsp;bezpečnostních důvodů vyplňte znovu.', true);
    }
}

$field = static fn(string $name, string $label, string $type, string $autocomplete, string $hintHtml = '', array $attrs = []): string => View::field($in, $errors, $name, $label, $type, $autocomplete, $hintHtml, $attrs);

$page('Instalace pekárny', View::title('Instalace pekárny', $method === 'POST' ? '' : 'Vyplňte adresy, údaje k&nbsp;databázi a&nbsp;účet majitele. Instalace pak trvá kolem půl minuty.')
    . $alert
    . View::checksSummary($checks, $method !== 'POST')
    . '<form method="post" class="stack" novalidate data-busy="Instaluji…"><input type="hidden" name="action" value="install">'
    . View::card('Krok 1 ze 3', 'Adresy', '',
        $field('systemUrl', 'Adresa systému', 'url', 'url', 'Doména, na kterou nahráváte tento balíček (administrace a&nbsp;API), s&nbsp;https://.')
        . $field('webUrl', 'Adresa webu pro zákazníky', 'url', 'url', 'Kde poběží web z&nbsp;bakery-website.zip. Na stejné doméně jako systém nechte stejnou adresu, jinak třeba https://pekarna.cz pro systém na https://system.pekarna.cz.'), 'step-1')
    . View::card('Krok 2 ze 3', 'Databáze MySQL nebo MariaDB', 'Údaje k&nbsp;databázi, kterou jste založili v&nbsp;administraci hostingu.',
        ($dbProblem !== null ? View::alert('danger', 'Databáze zatím nejde použít', $e($dbProblem), true) : '')
        . '<div class="row">' . $field('dbHost', 'Server', 'text', 'off') . $field('dbPort', 'Port', 'text', 'off', '', ['inputmode' => 'numeric']) . '</div>'
        . $field('dbName', 'Název databáze', 'text', 'off', '', ['placeholder' => 'např. pekarnaulipy_cz'])
        . $field('dbUser', 'Uživatel', 'text', 'off', '', ['placeholder' => 'např. pekarnaulipy_cz'])
        . $field('dbPass', 'Heslo k databázi', 'password', 'off'), 'step-2')
    . View::card('Krok 3 ze 3', 'Účet majitele', 'S&nbsp;ním se přihlásíte do administrace.',
        $field('ownerName', 'Jméno', 'text', 'name') . $field('ownerEmail', 'E-mail', 'email', 'username')
        . $field('ownerPassword', 'Heslo', 'password-new', 'new-password', 'Aspoň ' . Installer::MIN_PASSWORD . ' znaků.')
        . $field('ownerPassword2', 'Heslo znovu', 'password-new', 'new-password'), 'step-3')
    . '<div class="submit">' . View::button('Nainstalovat') . '<p class="note">Trvá to kolem půl minuty. Stránku mezitím nezavírejte.</p></div></form>',
    $errors === [] && $dbProblem === null ? 200 : 422, true);
