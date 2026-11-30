<?php

declare(strict_types=1);

namespace Bakery\Install;

use Bakery\Mail\LocalMail;
use Bakery\Support\Config;
use Bakery\Support\Database;
use Bakery\Support\DatabaseServer;
use Phinx\Console\PhinxApplication;
use Phinx\Wrapper\TextWrapper;

/**
 * One-time browser install for shared hosting without a shell (install/index.php in the FTP
 * package, docs/install-ftp.md): checks the server, writes api/.env from the form, runs the Phinx
 * migrations and seeders, creates the owner and locks itself (var/install.lock). On a locked site
 * with a newer upload it only runs the new migrations, after the owner signs in.
 *
 * Form input = array<string, string> with systemUrl (where this package runs: API, admin, /install/),
 * webUrl (the customer website from bakery-website.zip; the same origin or another subdomain), dbHost,
 * dbPort, dbName, dbUser, dbPass, ownerName, ownerEmail, ownerPassword, ownerPassword2. Without
 * systemUrl the system runs on webUrl.
 *
 * @phpstan-type Check array{label: string, ok: bool, detail: string, optional?: bool}
 */
final class Installer
{
    public const MIN_PHP = '8.3.0';
    /** PHP extensions the API and its libraries need (composer check-platform-reqs + gd, sodium). */
    public const EXTENSIONS = ['pdo_mysql', 'mbstring', 'json', 'openssl', 'sodium', 'gd', 'zip', 'dom', 'xmlreader', 'fileinfo', 'iconv'];
    public const MIN_PASSWORD = 10;
    /** mail_from_email of the demo data (A2SettingsSeeder). */
    public const DEMO_SENDER = 'objednavky@pekarnaulipy.cz';

    public function __construct(private readonly string $apiDir, private readonly string $mediaDir) {}

    public function envPath(): string
    {
        return $this->apiDir . '/.env';
    }

    public function lockPath(): string
    {
        return $this->apiDir . '/var/install.lock';
    }

    public function isLocked(): bool
    {
        return is_file($this->lockPath());
    }

    /**
     * Server checks shown before the form; any failing one blocks the install, except the
     * optional ones (only a warning: e-mails can still go through SMTP set in the admin).
     *
     * @return list<Check>
     */
    public function requirements(): array
    {
        $checks = [[
            'label' => 'PHP ' . self::MIN_PHP . ' nebo novější',
            'ok' => version_compare(PHP_VERSION, self::MIN_PHP, '>='),
            'detail' => 'Hosting má PHP ' . PHP_VERSION . '.',
        ]];
        $missing = array_values(array_filter(self::EXTENSIONS, static fn(string $ext): bool => !extension_loaded($ext)));
        $checks[] = [
            'label' => 'Rozšíření PHP: ' . implode(', ', self::EXTENSIONS),
            'ok' => $missing === [],
            'detail' => $missing === [] ? 'Všechna jsou zapnutá.' : 'Chybí ' . implode(', ', $missing) . ': zapněte je v administraci hostingu.',
        ];
        foreach (['api/' => $this->apiDir, 'api/var/' => $this->apiDir . '/var', 'media/' => $this->mediaDir] as $label => $dir) {
            if (!is_dir($dir)) {
                @mkdir($dir, 0775, true);
            }
            $ok = is_dir($dir) && is_writable($dir);
            $checks[] = [
                'label' => "Zápis do složky {$label}",
                'ok' => $ok,
                'detail' => $ok ? 'V pořádku.' : 'PHP do ní nemůže zapisovat: ve FTP klientovi jí nastavte práva 755 (případně 775).',
            ];
        }

        $local = LocalMail::detect();
        $checks[] = [
            'label' => 'Odesílání e-mailů bez SMTP (funkce mail())',
            'ok' => $local !== null,
            'optional' => true,
            'detail' => match ($local) {
                'mail' => 'Funkce mail() je zapnutá: e-maily začnou chodit hned po instalaci. Server SMTP můžete nastavit později.',
                'sendmail' => 'Funkce mail() je vypnutá, ale hosting má sendmail: e-maily začnou chodit hned po instalaci.',
                default => 'Hosting nemá funkci mail() ani sendmail. Instalaci to nebrání, jen po ní vyplňte server SMTP v Nastavení › E-maily › Odesílání.',
            },
        ];

        return $checks;
    }

    /** @param list<Check> $checks */
    public static function allOk(array $checks): bool
    {
        return array_filter($checks, static fn(array $c): bool => !$c['ok'] && !($c['optional'] ?? false)) === [];
    }

    /**
     * Sender for e-mails sent by mail() right after the install: an address on the website's own
     * domain (SPF and DMARC check the From domain; a foreign one lands in spam).
     */
    public static function senderFor(string $webUrl): string
    {
        $host = strtolower((string) parse_url($webUrl, PHP_URL_HOST));

        return 'objednavky@' . (str_starts_with($host, 'www.') ? substr($host, 4) : $host);
    }

    /**
     * Form errors by field name (Czech, for the person at the browser).
     *
     * @param array<string, string> $in
     * @return array<string, string>
     */
    public static function validate(array $in): array
    {
        $errors = [];
        foreach ($in as $key => $value) {
            if (preg_match('/[\x00-\x1F\x7F]/', $value) === 1) {
                $errors[$key] = 'Hodnota nesmí obsahovat zalomení řádku ani řídicí znaky.';
            }
        }
        $web = self::normalizeUrl($in['webUrl']);
        if ($web === null) {
            $errors['webUrl'] ??= 'Zadejte adresu webu ve tvaru https://vase-domena.cz (bez cesty).';
        }
        $system = self::normalizeUrl(self::systemInput($in));
        if (trim($in['systemUrl'] ?? '') === '') {
            $system = $web;
        } elseif ($system === null) {
            $errors['systemUrl'] ??= 'Zadejte adresu systému ve tvaru https://system.vase-domena.cz (bez cesty).';
        } elseif ($web !== null && !self::sameSite($web, $system)) {
            // Customer accounts and the CSRF pair are cookies of the system: a browser only sends
            // them to the website's API calls when both share the domain.
            $errors['webUrl'] ??= 'Web a systém musí běžet na stejné doméně nebo na jejích subdoménách (např. pekarna.cz a system.pekarna.cz).';
        } elseif ($web !== null && parse_url($web, PHP_URL_SCHEME) !== parse_url($system, PHP_URL_SCHEME)) {
            $errors['webUrl'] ??= 'Web i systém musí mít stejný protokol (oba https://).';
        }
        foreach (['dbHost' => 'server', 'dbName' => 'název databáze', 'dbUser' => 'uživatele'] as $key => $what) {
            if (trim($in[$key]) === '') {
                $errors[$key] ??= "Vyplňte {$what}.";
            }
        }
        if (preg_match('/^\d{1,5}$/', trim($in['dbPort'])) !== 1) {
            $errors['dbPort'] ??= 'Port je číslo, obvykle 3306.';
        }
        if (trim($in['ownerName']) === '') {
            $errors['ownerName'] ??= 'Vyplňte jméno.';
        }
        if (filter_var(trim($in['ownerEmail']), FILTER_VALIDATE_EMAIL) === false) {
            $errors['ownerEmail'] ??= 'Zadejte platný e-mail.';
        }
        if (mb_strlen($in['ownerPassword']) < self::MIN_PASSWORD) {
            $errors['ownerPassword'] ??= 'Heslo musí mít aspoň ' . self::MIN_PASSWORD . ' znaků.';
        } elseif ($in['ownerPassword'] !== $in['ownerPassword2']) {
            $errors['ownerPassword2'] ??= 'Hesla se neshodují.';
        }

        return $errors;
    }

    /** "https://Pekarna.cz/" → "https://pekarna.cz"; null for anything with a path, query or other scheme. */
    public static function normalizeUrl(string $url): ?string
    {
        $parts = parse_url(trim($url));
        if (!is_array($parts) || !isset($parts['scheme'], $parts['host']) || !in_array(strtolower($parts['scheme']), ['http', 'https'], true)) {
            return null;
        }
        if (isset($parts['user']) || isset($parts['query']) || isset($parts['fragment']) || !in_array($parts['path'] ?? '', ['', '/'], true)) {
            return null;
        }

        return strtolower($parts['scheme']) . '://' . strtolower($parts['host']) . (isset($parts['port']) ? ':' . $parts['port'] : '');
    }

    /**
     * The system's own address: the form field, or the website's when the form has none.
     *
     * @param array<string, string> $in
     */
    public static function systemInput(array $in): string
    {
        $system = trim($in['systemUrl'] ?? '');

        return $system !== '' ? $system : $in['webUrl'];
    }

    /**
     * Same site for cookies (SameSite=Lax/Strict): the same host, or hosts sharing the last two
     * labels (pekarna.cz, www.pekarna.cz, system.pekarna.cz). IP addresses only match themselves.
     */
    public static function sameSite(string $a, string $b): bool
    {
        $site = static function (string $url): string {
            $host = (string) parse_url($url, PHP_URL_HOST);
            if (filter_var(trim($host, '[]'), FILTER_VALIDATE_IP) !== false) {
                return $host;
            }

            return implode('.', array_slice(explode('.', $host), -2));
        };

        return $site($a) === $site($b);
    }

    /**
     * Null when the database is reachable and a supported MySQL/MariaDB (DatabaseServer), otherwise the reason in Czech.
     *
     * @param array<string, string> $in
     */
    public static function databaseProblem(array $in): ?string
    {
        try {
            $pdo = Database::connect(self::dbConfig($in));
            $server = DatabaseServer::of($pdo);
        } catch (\PDOException $e) {
            return 'Nepodařilo se připojit k databázi (' . $e->getMessage() . '). Zkontrolujte server, port, název, uživatele a heslo.';
        }

        return $server->problem();
    }

    /** @param array<string, string> $in */
    private static function dbConfig(array $in): Config
    {
        return new Config([
            'DB_HOST' => trim($in['dbHost']),
            'DB_PORT' => trim($in['dbPort']),
            'DB_NAME' => trim($in['dbName']),
            'DB_USER' => trim($in['dbUser']),
            'DB_PASS' => $in['dbPass'],
        ]);
    }

    /**
     * The api/.env the form produces, with fresh secrets. The owner's password is not in it.
     *
     * @param array<string, string> $in
     * @param array<string, string> $secrets APP_KEY, ORDER_LINK_SECRET, CRON_TOKEN
     */
    public static function envFile(array $in, array $secrets): string
    {
        $web = (string) self::normalizeUrl($in['webUrl']);
        $system = (string) self::normalizeUrl(self::systemInput($in));
        $host = (string) parse_url($web, PHP_URL_HOST);
        $origins = [$web];
        $twin = str_starts_with($host, 'www.') ? substr($host, 4) : 'www.' . $host;
        if (filter_var($host, FILTER_VALIDATE_IP) === false && str_contains($twin, '.')) {
            $origins[] = str_replace('://' . $host, '://' . $twin, $web);
        }
        // The admin and the workshop app call the API from the system's own origin.
        $origins[] = $system;
        // Same origin: photos load from /media of the website's own host (www twin included).
        // Website on another subdomain: absolute, the website has no /media of its own.
        $mediaUrl = $system === $web ? '/media' : $system . '/media';
        $values = [
            '# Written by the browser installer (install/) on ' . gmdate('Y-m-d H:i') . ' UTC. Never upload it anywhere else.' => null,
            'APP_ENV' => 'prod',
            'APP_TZ' => 'Europe/Prague',
            'WEB_URL' => $web,
            'ADMIN_URL' => $system . '/admin',
            'ALLOWED_ORIGINS' => implode(',', array_values(array_unique($origins))),
            'COOKIE_SECURE' => str_starts_with($system, 'https://') ? '1' : '0',
            'APP_KEY' => $secrets['APP_KEY'],
            'DB_HOST' => trim($in['dbHost']),
            'DB_PORT' => trim($in['dbPort']),
            'DB_NAME' => trim($in['dbName']),
            'DB_USER' => trim($in['dbUser']),
            'DB_PASS' => $in['dbPass'],
            '# E-mail: empty MAIL_HOST = the admin decides (Nastavení › E-maily › Odesílání): its SMTP server, or the hosting\'s mail() while none is set.' => null,
            'MAIL_HOST' => '',
            'E08_DELAY_MINUTES' => '15',
            'ORDER_LINK_SECRET' => $secrets['ORDER_LINK_SECRET'],
            'ORDER_LINK_KEY_ID' => 'k1',
            'MEDIA_DIR' => '../media',
            'MEDIA_URL' => $mediaUrl,
            'EXPORT_DIR' => '',
            '# E-mails and exports run after API requests (at most once a minute), no cron needed.' => null,
            'WORKER_AUTO' => '1',
            '# Optional cron by URL: ' . $system . '/api/cron.php?token=<CRON_TOKEN>' => null,
            'CRON_TOKEN' => $secrets['CRON_TOKEN'],
        ];
        $lines = [];
        foreach ($values as $key => $value) {
            $lines[] = $value === null ? $key : $key . '=' . self::envValue($value);
        }

        return implode("\n", $lines) . "\n";
    }

    /** A .env value phpdotenv reads back verbatim (single quotes are literal, without escapes). */
    public static function envValue(string $value): string
    {
        if ($value === '' || preg_match('/^[A-Za-z0-9_.,:\/@+=-]+$/', $value) === 1) {
            return $value;
        }
        if (!str_contains($value, "'")) {
            return "'" . $value . "'";
        }

        return '"' . strtr($value, ['\\' => '\\\\', '"' => '\\"', '$' => '\\$']) . '"';
    }

    /** @return array<string, string> */
    public static function newSecrets(): array
    {
        return [
            'APP_KEY' => 'base64:' . base64_encode(random_bytes(32)),
            'ORDER_LINK_SECRET' => bin2hex(random_bytes(32)),
            'CRON_TOKEN' => bin2hex(random_bytes(20)),
        ];
    }

    /**
     * Fresh install: writes api/.env, runs migrations + seeders, sets the owner and the site
     * addresses, then writes the lock. A second call after a failure is safe (seeders only fill
     * empty tables), and an install that already wrote the lock refuses.
     *
     * @param array<string, string> $in
     */
    public function install(array $in): InstallResult
    {
        if ($this->isLocked()) {
            return new InstallResult(false, 'Instalace už proběhla.');
        }
        $env = self::envFile($in, self::newSecrets());
        $tmp = $this->envPath() . '.tmp';
        if (@file_put_contents($tmp, $env, LOCK_EX) === false || !@rename($tmp, $this->envPath())) {
            @unlink($tmp);

            return new InstallResult(false, 'Soubor api/.env nejde zapsat: povolte zápis do složky api/.');
        }
        @chmod($this->envPath(), 0600);

        $email = strtolower(trim($in['ownerEmail']));
        $result = $this->runPhinx([
            'OWNER_EMAIL' => $email,
            'OWNER_NAME' => trim($in['ownerName']),
            'OWNER_PASSWORD' => $in['ownerPassword'],
        ]);
        if (!$result->ok) {
            return $result;
        }

        $config = Config::load($this->apiDir);
        $pdo = Database::connect($config);
        // The seeder leaves an existing owner alone (a reinstall over an old database): the
        // person at the form gets the account they just typed in any case.
        $pdo->prepare('UPDATE staff_users SET name = ?, password_hash = ?, status = \'active\' WHERE email = ?')
            ->execute([trim($in['ownerName']), password_hash($in['ownerPassword'], PASSWORD_ARGON2ID), $email]);
        $set = $pdo->prepare('INSERT INTO settings (`key`, `value`, updated_at) VALUES (?, ?, UTC_TIMESTAMP())
            ON DUPLICATE KEY UPDATE `value` = ?, updated_at = UTC_TIMESTAMP()');
        $set->execute(['web_url', $config->get('WEB_URL'), $config->get('WEB_URL')]);
        $set->execute(['admin_url', $config->get('ADMIN_URL'), $config->get('ADMIN_URL')]);
        // Without SMTP the first orders go out by mail(): give them a sender on the own domain
        // instead of the demo bakery's (left alone when a reinstall finds a real one).
        $from = Database::run($pdo, "SELECT `value` FROM settings WHERE `key` = 'mail_from_email'")->fetchColumn();
        if ($from === false || in_array($from, ['', self::DEMO_SENDER], true)) {
            $sender = self::senderFor($config->get('WEB_URL'));
            $set->execute(['mail_from_email', $sender, $sender]);
        }

        if (!$this->writeLock('install')) {
            return new InstallResult(false, 'Zámek api/var/install.lock nejde zapsat: povolte zápis do složky api/var/.');
        }

        return new InstallResult(true, $this->redact($result->output));
    }

    /** Migrations of this upload that the database doesn't have yet. */
    public function pendingMigrations(): int
    {
        $files = array_map(
            static fn(string $f): string => (string) strtok(basename($f), '_'),
            glob($this->apiDir . '/db/migrations/*.php') ?: [],
        );
        $done = Database::run(Database::connect(Config::load($this->apiDir)), 'SELECT version FROM migrations')->fetchAll(\PDO::FETCH_COLUMN);

        return count(array_diff($files, array_map('strval', $done)));
    }

    /** The active owner with this e-mail and password (upgrade after a new upload). */
    public function isOwner(string $email, string $password): bool
    {
        $stmt = Database::connect(Config::load($this->apiDir))->prepare('SELECT s.password_hash FROM staff_users s
            JOIN roles r ON r.id = s.role_id WHERE s.email = ? AND r.slug = \'majitel\' AND s.status = \'active\'');
        $stmt->execute([strtolower(trim($email))]);
        $hash = $stmt->fetchColumn();

        return is_string($hash) && password_verify($password, $hash);
    }

    /** New migrations + seeders after uploading a newer package (data and admin edits stay). */
    public function upgrade(): InstallResult
    {
        $result = $this->runPhinx([]);
        if ($result->ok) {
            $this->writeLock('upgrade');
        }

        return new InstallResult($result->ok, $this->redact($result->output));
    }

    /** @param array<string, string> $env read by the seeders through Config::load (getenv) */
    private function runPhinx(array $env): InstallResult
    {
        if (PHP_SAPI !== 'cli') {
            @set_time_limit(300);
        }
        $previous = [];
        foreach ($env as $key => $value) {
            $previous[$key] = getenv($key);
            putenv("{$key}={$value}");
        }
        try {
            $options = ['configuration' => $this->apiDir . '/phinx.php', 'parser' => 'php', 'environment' => 'dev'];
            $migrate = new TextWrapper(new PhinxApplication(), $options);
            $output = $migrate->getMigrate();
            if ($migrate->getExitCode() !== 0) {
                return new InstallResult(false, $output);
            }
            $seed = new TextWrapper(new PhinxApplication(), $options);
            $output .= "\n" . $seed->getSeed();

            return new InstallResult($seed->getExitCode() === 0, $output);
        } catch (\Throwable $e) {
            error_log('installer: ' . $e->getMessage());

            return new InstallResult(false, $e->getMessage());
        } finally {
            foreach ($previous as $key => $value) {
                putenv($value === false ? $key : "{$key}={$value}");
            }
        }
    }

    private function writeLock(string $what): bool
    {
        $dir = dirname($this->lockPath());
        if (!is_dir($dir)) {
            @mkdir($dir, 0775, true);
        }

        return @file_put_contents($this->lockPath(), json_encode(['done' => $what, 'at' => gmdate('c')]) . "\n", FILE_APPEND | LOCK_EX) !== false;
    }

    /** Phinx prints the database name and the seeder may print a password: keep the log to the steps. */
    private function redact(string $output): string
    {
        return (string) preg_replace('/^.*(password|using database).*$\n?/mi', '', $output);
    }
}
