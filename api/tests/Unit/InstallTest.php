<?php

declare(strict_types=1);

namespace Bakery\Tests\Unit;

use Bakery\Install\Installer;
use Bakery\Install\Token;
use Bakery\Settings\SecretBox;
use Bakery\Support\Config;
use PHPUnit\Framework\TestCase;

final class InstallTest extends TestCase
{
    public function testTokenIsOffWhenShortAndComparedExactly(): void
    {
        $token = str_repeat('a1', 10);

        self::assertFalse(Token::enabled(''));
        self::assertFalse(Token::enabled('short-token'));
        self::assertFalse(Token::matches('', ''));
        self::assertFalse(Token::matches('short', 'short'));
        self::assertTrue(Token::enabled($token));
        self::assertTrue(Token::matches($token, " {$token} "));
        self::assertFalse(Token::matches($token, $token . 'x'));
        self::assertFalse(Token::matches($token, ''));
    }

    public function testProblemsNameMissingSettingsAndUnwritableFolders(): void
    {
        $dir = sys_get_temp_dir() . '/bakery-install-' . bin2hex(random_bytes(4));
        mkdir($dir);
        touch($dir . '/blocker'); // a file where the media folder should be created
        try {
            $installer = new Installer(new Config(['APP_ENV' => 'dev', 'APP_KEY' => 'nope', 'ORDER_LINK_SECRET' => 'short', 'MEDIA_DIR' => 'blocker/media']), $dir);
            $problems = implode("\n", $installer->problems());

            self::assertStringContainsString('chybí hodnota DB_HOST', $problems);
            self::assertStringContainsString('chybí hodnota WEB_URL', $problems);
            self::assertStringContainsString('APP_ENV=prod', $problems);
            self::assertStringContainsString('ORDER_LINK_SECRET', $problems);
            self::assertStringContainsString('APP_KEY', $problems);
            self::assertStringContainsString('pro fotky (MEDIA_DIR)', $problems);
            self::assertStringNotContainsString('EXPORT_DIR', $problems);
            self::assertDirectoryExists($dir . '/var/exports', 'the export folder is created on the way');
            self::assertStringNotContainsString('databázi', $problems, 'no DB check while .env is incomplete');
        } finally {
            @rmdir($dir . '/var/exports');
            @rmdir($dir . '/var');
            @unlink($dir . '/blocker');
            @rmdir($dir);
        }
    }

    public function testSuggestedSecretsAreUsable(): void
    {
        $secrets = Installer::suggestedSecrets();

        self::assertTrue((new SecretBox($secrets['APP_KEY']))->available());
        self::assertGreaterThanOrEqual(32, strlen($secrets['ORDER_LINK_SECRET']));
        self::assertTrue(Token::enabled($secrets['CRON_TOKEN']));
        self::assertNotSame($secrets, Installer::suggestedSecrets());
    }
}
