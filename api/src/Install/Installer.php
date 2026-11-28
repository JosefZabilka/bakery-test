<?php

declare(strict_types=1);

namespace Bakery\Install;

use Bakery\Settings\SecretBox;
use Bakery\Support\Config;
use Bakery\Support\Database;
use Phinx\Console\PhinxApplication;
use Phinx\Wrapper\TextWrapper;

/**
 * Install/upgrade on shared hosting without a shell (public/install.php): checks the server and
 * .env, then runs the Phinx migrations and seeders. Demo seeders only run with APP_ENV=dev,
 * the others only fill empty tables, so running it again after an upload is safe.
 */
final class Installer
{
    /** PHP extensions the API and its libraries need (composer check-platform-reqs + gd, sodium). */
    public const EXTENSIONS = ['pdo_mysql', 'mbstring', 'json', 'openssl', 'sodium', 'gd', 'zip', 'dom', 'xmlreader', 'fileinfo', 'iconv'];

    public function __construct(private readonly Config $config, private readonly string $apiDir) {}

    /**
     * Everything that blocks the install (an old PHP never gets here: Composer's platform check
     * stops it first), as Czech sentences for the person at the FTP client.
     *
     * @return list<string>
     */
    public function problems(): array
    {
        $problems = [];
        foreach (self::EXTENSIONS as $ext) {
            if (!extension_loaded($ext)) {
                $problems[] = "Chybí rozšíření PHP {$ext} (zapněte ho v administraci hostingu).";
            }
        }
        foreach (['DB_HOST', 'DB_NAME', 'DB_USER', 'WEB_URL', 'ADMIN_URL', 'ALLOWED_ORIGINS', 'OWNER_EMAIL'] as $key) {
            if (trim($this->config->get($key, '')) === '') {
                $problems[] = "V souboru api/.env chybí hodnota {$key}.";
            }
        }
        if ($this->config->get('APP_ENV', 'prod') === 'dev') {
            $problems[] = 'APP_ENV=dev patří jen na vývojový počítač (nahrála by se ukázková data), na hostingu nastavte APP_ENV=prod.';
        }
        if (strlen(trim($this->config->get('ORDER_LINK_SECRET', ''))) < 32) {
            $problems[] = 'ORDER_LINK_SECRET v api/.env musí mít aspoň 32 znaků.';
        }
        if (!(new SecretBox($this->config->get('APP_KEY', '')))->available()) {
            $problems[] = 'APP_KEY v api/.env chybí nebo nemá tvar base64:… (32 bajtů).';
        }
        foreach ($this->writableDirs() as $label => $dir) {
            if (!is_dir($dir) && !@mkdir($dir, 0775, true) && !is_dir($dir)) {
                $problems[] = "Složku {$label} nejde vytvořit, povolte zápis do nadřazené složky.";
            } elseif (!is_writable($dir)) {
                $problems[] = "Do složky {$label} nejde zapisovat, nastavte jí práva pro zápis.";
            }
        }
        if ($problems === []) {
            try {
                $version = (string) Database::run(Database::connect($this->config), 'SELECT VERSION()')->fetchColumn();
                if (stripos($version, 'mariadb') !== false || version_compare($version, '8.0.19', '<')) {
                    $problems[] = "Databáze je {$version}, aplikace potřebuje MySQL 8.0.19 nebo novější (ne MariaDB).";
                }
            } catch (\PDOException $e) {
                $problems[] = 'Nepodařilo se připojit k databázi: ' . $e->getMessage();
            }
        }

        return $problems;
    }

    /** Runs the migrations, then the seeders; returns Phinx's output (incl. a generated owner password). */
    public function run(): InstallResult
    {
        @set_time_limit(300);
        $options = ['configuration' => $this->apiDir . '/phinx.php', 'parser' => 'php', 'environment' => 'dev'];
        $migrate = new TextWrapper(new PhinxApplication(), $options);
        $output = $migrate->getMigrate();
        if ($migrate->getExitCode() !== 0) {
            return new InstallResult(false, $output);
        }
        $seed = new TextWrapper(new PhinxApplication(), $options);
        $output .= "\n" . $seed->getSeed();

        return new InstallResult($seed->getExitCode() === 0, $output);
    }

    /**
     * Fresh random values to paste into .env.
     *
     * @return array<string, string>
     */
    public static function suggestedSecrets(): array
    {
        return [
            'APP_KEY' => 'base64:' . base64_encode(random_bytes(32)),
            'ORDER_LINK_SECRET' => bin2hex(random_bytes(32)),
            'CRON_TOKEN' => bin2hex(random_bytes(20)),
        ];
    }

    /** @return array<string, string> label => absolute directory */
    private function writableDirs(): array
    {
        return [
            'pro fotky (MEDIA_DIR)' => $this->config->path('MEDIA_DIR', $this->apiDir, $this->apiDir . '/public/media'),
            'pro exporty (EXPORT_DIR)' => $this->config->path('EXPORT_DIR', $this->apiDir, $this->apiDir . '/var/exports'),
        ];
    }
}
