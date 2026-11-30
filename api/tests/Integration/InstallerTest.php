<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Install\Installer;
use Bakery\Support\Database;

/**
 * The browser installer end to end on the test database: a throwaway api folder (phinx.php, db/,
 * vendor link) gets its .env from the form, the migrations and seeders run, the owner signs in.
 */
final class InstallerTest extends DatabaseTestCase
{
    /** One folder per class: Phinx require_once's migrations, a second copy would redeclare them. */
    private static string $root = '';
    private string $dir;

    public static function setUpBeforeClass(): void
    {
        $api = dirname(__DIR__, 2);
        self::$root = sys_get_temp_dir() . '/bakery-installer-' . bin2hex(random_bytes(4));
        mkdir(self::$root . '/api', 0775, true);
        copy($api . '/phinx.php', self::$root . '/api/phinx.php');
        symlink($api . '/vendor', self::$root . '/api/vendor');
        // Copied, not linked: the seeders read the .env next to their own folder.
        self::copyTree($api . '/db', self::$root . '/api/db');
    }

    public static function tearDownAfterClass(): void
    {
        exec('rm -rf ' . escapeshellarg(self::$root));
    }

    protected function setUp(): void
    {
        parent::setUp();
        // An empty shop: the seeders fill what the installer is meant to fill.
        $this->pdo->exec('DELETE FROM staff_users');
        $this->pdo->exec('DELETE FROM settings');
        $this->dir = self::$root;
        exec('rm -rf ' . escapeshellarg($this->dir . '/api/.env') . ' ' . escapeshellarg($this->dir . '/api/var') . ' ' . escapeshellarg($this->dir . '/media'));
        @unlink($this->dir . '/api/db/migrations/29991231000000_future_change.php');
    }

    private static function copyTree(string $from, string $to): void
    {
        mkdir($to, 0775, true);
        foreach (new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($from, \FilesystemIterator::SKIP_DOTS), \RecursiveIteratorIterator::SELF_FIRST) as $item) {
            \assert($item instanceof \SplFileInfo);
            $target = $to . substr($item->getPathname(), strlen($from));
            $item->isDir() ? @mkdir($target, 0775, true) : copy($item->getPathname(), $target);
        }
    }

    /**
     * @param array<string, string> $overrides
     * @return array<string, string>
     */
    private function form(array $overrides = []): array
    {
        $config = $this->config();

        return array_merge([
            'webUrl' => 'https://pekarna.example',
            'dbHost' => $config->get('DB_HOST'),
            'dbPort' => $config->get('DB_PORT', '3306'),
            'dbName' => $config->get('DB_TEST_NAME', 'bakery_test'),
            'dbUser' => $config->get('DB_USER'),
            'dbPass' => $config->get('DB_PASS', ''),
            'ownerName' => 'Jana Nováková',
            'ownerEmail' => 'Jana@Pekarna.example',
            'ownerPassword' => 'heslo-od-instalace',
            'ownerPassword2' => 'heslo-od-instalace',
        ], $overrides);
    }

    private function installer(): Installer
    {
        return new Installer($this->dir . '/api', $this->dir . '/media');
    }

    public function testTheDatabaseCheckNamesWrongCredentialsAndAcceptsMysql8(): void
    {
        self::assertNull(Installer::databaseProblem($this->form()));
        self::assertStringContainsString('Nepodařilo se připojit', (string) Installer::databaseProblem($this->form(['dbPass' => 'spatne-heslo'])));
    }

    public function testInstallWritesEnvSeedsTheShopCreatesTheOwnerAndLocks(): void
    {
        $installer = $this->installer();
        self::assertFalse($installer->isLocked());

        $result = $installer->install($this->form());

        self::assertTrue($result->ok, $result->output);
        self::assertStringNotContainsString('heslo-od-instalace', $result->output);
        self::assertTrue($installer->isLocked());
        $env = (string) file_get_contents($this->dir . '/api/.env');
        self::assertStringContainsString('WEB_URL=https://pekarna.example', $env);
        self::assertStringNotContainsString('heslo-od-instalace', $env, 'the owner password never lands on disk');
        self::assertSame('0600', substr(sprintf('%o', fileperms($this->dir . '/api/.env')), -4));
        self::assertFileExists($this->dir . '/media/mock/baguette.jpg', 'catalogue photos land in ../media');

        self::assertTrue($installer->isOwner('jana@pekarna.example', 'heslo-od-instalace'));
        self::assertFalse($installer->isOwner('jana@pekarna.example', 'jine-heslo-123'));
        self::assertSame('Jana Nováková', Database::run($this->pdo, "SELECT name FROM staff_users WHERE email = 'jana@pekarna.example'")->fetchColumn());
        self::assertSame('https://pekarna.example', Database::run($this->pdo, "SELECT value FROM settings WHERE `key` = 'web_url'")->fetchColumn());
        self::assertSame('https://pekarna.example/admin', Database::run($this->pdo, "SELECT value FROM settings WHERE `key` = 'admin_url'")->fetchColumn());
        self::assertSame('objednavky@pekarna.example', Database::run($this->pdo, "SELECT value FROM settings WHERE `key` = 'mail_from_email'")->fetchColumn(), 'mail() sender on the own domain, not the demo one');
        self::assertGreaterThan(0, (int) Database::run($this->pdo, 'SELECT COUNT(*) FROM products')->fetchColumn());
        self::assertSame(0, (int) Database::run($this->pdo, 'SELECT COUNT(*) FROM reservations')->fetchColumn(), 'no demo orders in production');
        self::assertSame(0, $installer->pendingMigrations());

        $again = $installer->install($this->form(['ownerEmail' => 'utocnik@example.com']));
        self::assertFalse($again->ok, 'a locked installer refuses a second install');
        self::assertFalse($installer->isOwner('utocnik@example.com', 'heslo-od-instalace'));

        self::assertTrue($installer->upgrade()->ok, 'upgrade after a new upload is a no-op on a current database');
    }

    public function testAReinstallOverAnOldDatabaseGivesTheFormsOwnerTheNewPassword(): void
    {
        $this->createStaff('jana@pekarna.example', 'stare-heslo-123', 'majitel');

        self::assertTrue($this->installer()->install($this->form())->ok);

        self::assertTrue($this->installer()->isOwner('jana@pekarna.example', 'heslo-od-instalace'));
    }

    public function testAReinstallKeepsARealSender(): void
    {
        $this->pdo->exec("INSERT INTO settings (`key`, `value`) VALUES ('mail_from_email', 'pekar@moje-pekarna.cz')");

        self::assertTrue($this->installer()->install($this->form())->ok);

        self::assertSame('pekar@moje-pekarna.cz', Database::run($this->pdo, "SELECT value FROM settings WHERE `key` = 'mail_from_email'")->fetchColumn());
    }

    public function testPendingMigrationsCountsFilesTheDatabaseLacks(): void
    {
        self::assertTrue($this->installer()->install($this->form())->ok);
        touch($this->dir . '/api/db/migrations/29991231000000_future_change.php');

        self::assertSame(1, $this->installer()->pendingMigrations());
    }
}
