<?php

declare(strict_types=1);

namespace Bakery\Tests\Unit;

use Bakery\Install\Installer;
use Bakery\Install\Token;
use Bakery\Settings\SecretBox;
use Dotenv\Dotenv;
use PHPUnit\Framework\TestCase;

final class InstallTest extends TestCase
{
    /**
     * @param array<string, string> $overrides
     * @return array<string, string>
     */
    private static function input(array $overrides = []): array
    {
        return array_merge([
            'webUrl' => 'https://pekarna.example',
            'dbHost' => 'localhost',
            'dbPort' => '3306',
            'dbName' => 'pekarna',
            'dbUser' => 'pekarna',
            'dbPass' => 'db-heslo',
            'ownerName' => 'Jana Nováková',
            'ownerEmail' => 'jana@pekarna.example',
            'ownerPassword' => 'dlouhe-heslo-1',
            'ownerPassword2' => 'dlouhe-heslo-1',
        ], $overrides);
    }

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

    public function testACompleteFormIsValid(): void
    {
        self::assertSame([], Installer::validate(self::input()));
        self::assertSame([], Installer::validate(self::input(['dbPass' => ''])), 'some local MySQL users have no password');
    }

    public function testValidationNamesEveryBadField(): void
    {
        $errors = Installer::validate(self::input([
            'webUrl' => 'https://pekarna.example/obchod',
            'dbHost' => ' ',
            'dbPort' => 'abc',
            'dbName' => '',
            'dbUser' => '',
            'ownerName' => '',
            'ownerEmail' => 'jana@',
            'ownerPassword' => 'kratke',
            'ownerPassword2' => 'kratke',
        ]));

        self::assertSame(['webUrl', 'dbHost', 'dbName', 'dbUser', 'dbPort', 'ownerName', 'ownerEmail', 'ownerPassword'], array_keys($errors));
        self::assertSame(['ownerPassword2' => 'Hesla se neshodují.'], Installer::validate(self::input(['ownerPassword2' => 'jine-heslo-22'])));
        self::assertArrayHasKey('dbPass', Installer::validate(self::input(['dbPass' => "a\nAPP_ENV=dev"])), 'no line breaks into .env');
    }

    public function testUrlsAreNormalisedToAnOrigin(): void
    {
        self::assertSame('https://pekarna.example', Installer::normalizeUrl(' https://Pekarna.Example/ '));
        self::assertSame('http://localhost:8787', Installer::normalizeUrl('http://localhost:8787'));
        self::assertNull(Installer::normalizeUrl('pekarna.example'));
        self::assertNull(Installer::normalizeUrl('ftp://pekarna.example'));
        self::assertNull(Installer::normalizeUrl('https://pekarna.example/?a=1'));
        self::assertNull(Installer::normalizeUrl('https://user@pekarna.example'));
    }

    public function testEnvValuesReadBackVerbatim(): void
    {
        $values = ['plain', 'with space', "it's", 'say "hi"', 'a$b${HOME}', 'back\\slash', '#not-a-comment', "both'\"\$\\", ''];
        $env = '';
        foreach ($values as $i => $value) {
            $env .= "K{$i}=" . Installer::envValue($value) . "\n";
        }
        $parsed = Dotenv::parse($env);

        foreach ($values as $i => $value) {
            self::assertSame($value, $parsed["K{$i}"], "value {$i}");
        }
    }

    public function testEnvFileHasTheSiteDatabaseAndSecretsButNoOwnerPassword(): void
    {
        $secrets = Installer::newSecrets();
        $env = Installer::envFile(self::input(['dbPass' => "p'w\"d\$x"]), $secrets);
        $parsed = Dotenv::parse($env);

        self::assertSame('prod', $parsed['APP_ENV']);
        self::assertSame('https://pekarna.example', $parsed['WEB_URL']);
        self::assertSame('https://pekarna.example/admin', $parsed['ADMIN_URL']);
        self::assertSame('https://pekarna.example,https://www.pekarna.example', $parsed['ALLOWED_ORIGINS']);
        self::assertSame('1', $parsed['COOKIE_SECURE']);
        self::assertSame("p'w\"d\$x", $parsed['DB_PASS']);
        self::assertSame($secrets['APP_KEY'], $parsed['APP_KEY']);
        self::assertSame($secrets['ORDER_LINK_SECRET'], $parsed['ORDER_LINK_SECRET']);
        self::assertSame($secrets['CRON_TOKEN'], $parsed['CRON_TOKEN']);
        self::assertSame('1', $parsed['WORKER_AUTO']);
        self::assertSame('../media', $parsed['MEDIA_DIR']);
        self::assertStringNotContainsString('dlouhe-heslo-1', $env);
        self::assertArrayNotHasKey('OWNER_PASSWORD', $parsed);
        self::assertArrayNotHasKey('INSTALL_TOKEN', $parsed);

        $local = Dotenv::parse(Installer::envFile(self::input(['webUrl' => 'http://www.pekarna.example']), $secrets));
        self::assertSame('http://www.pekarna.example,http://pekarna.example', $local['ALLOWED_ORIGINS']);
        self::assertSame('0', $local['COOKIE_SECURE']);
        self::assertSame('http://127.0.0.1:8787', Dotenv::parse(Installer::envFile(self::input(['webUrl' => 'http://127.0.0.1:8787']), $secrets))['ALLOWED_ORIGINS']);
    }

    public function testSystemOnASubdomainServesTheWebsiteFromAnotherHost(): void
    {
        $env = Dotenv::parse(Installer::envFile(self::input([
            'systemUrl' => 'https://system.pekarna.example/',
            'webUrl' => 'https://pekarna.example',
        ]), Installer::newSecrets()));

        self::assertSame('https://pekarna.example', $env['WEB_URL'], 'order links in e-mails go to the website');
        self::assertSame('https://system.pekarna.example/admin', $env['ADMIN_URL']);
        self::assertSame('https://pekarna.example,https://www.pekarna.example,https://system.pekarna.example', $env['ALLOWED_ORIGINS']);
        self::assertSame('https://system.pekarna.example/media', $env['MEDIA_URL'], 'the website has no /media of its own');
        self::assertSame('1', $env['COOKIE_SECURE']);

        $same = Dotenv::parse(Installer::envFile(self::input(['systemUrl' => 'https://pekarna.example']), Installer::newSecrets()));
        self::assertSame('/media', $same['MEDIA_URL']);
        self::assertSame('https://pekarna.example,https://www.pekarna.example', $same['ALLOWED_ORIGINS']);
        self::assertSame($same['ADMIN_URL'], Dotenv::parse(Installer::envFile(self::input(), Installer::newSecrets()))['ADMIN_URL'], 'no systemUrl = system on the website');
    }

    public function testWebsiteAndSystemMustShareTheSiteAndTheScheme(): void
    {
        self::assertSame([], Installer::validate(self::input(['systemUrl' => 'https://system.pekarna.example'])));
        self::assertSame([], Installer::validate(self::input(['systemUrl' => 'https://pekarna.example', 'webUrl' => 'https://www.pekarna.example'])));
        self::assertSame([], Installer::validate(self::input(['systemUrl' => 'http://127.0.0.1:8792', 'webUrl' => 'http://127.0.0.1:8791'])));
        self::assertArrayHasKey('webUrl', Installer::validate(self::input(['systemUrl' => 'https://system.jina-domena.example'])), 'cookies would not reach the system');
        self::assertArrayHasKey('webUrl', Installer::validate(self::input(['systemUrl' => 'http://system.pekarna.example'])));
        self::assertArrayHasKey('systemUrl', Installer::validate(self::input(['systemUrl' => 'https://system.pekarna.example/api'])));
        self::assertTrue(Installer::sameSite('http://pekarna.localhost:8791', 'http://system.pekarna.localhost:8791'));
        self::assertFalse(Installer::sameSite('http://127.0.0.1', 'http://127.0.0.2'));
    }

    public function testNewSecretsAreUsable(): void
    {
        $secrets = Installer::newSecrets();

        self::assertTrue((new SecretBox($secrets['APP_KEY']))->available());
        self::assertGreaterThanOrEqual(32, strlen($secrets['ORDER_LINK_SECRET']));
        self::assertTrue(Token::enabled($secrets['CRON_TOKEN']));
        self::assertNotSame($secrets, Installer::newSecrets());
    }

    public function testRequirementsFlagFoldersPhpCannotWrite(): void
    {
        $dir = sys_get_temp_dir() . '/bakery-install-' . bin2hex(random_bytes(4));
        mkdir($dir . '/api', 0775, true);
        touch($dir . '/blocker'); // a file where the media folder should be created
        try {
            $checks = (new Installer($dir . '/api', $dir . '/blocker/media'))->requirements();
            $byLabel = array_column($checks, 'ok', 'label');

            self::assertTrue($byLabel['PHP 8.3.0 nebo novější']);
            self::assertTrue($byLabel['Zápis do složky api/']);
            self::assertTrue($byLabel['Zápis do složky api/var/']);
            self::assertDirectoryExists($dir . '/api/var', 'created on the way');
            self::assertFalse($byLabel['Zápis do složky media/']);
            self::assertFalse(Installer::allOk($checks));
            self::assertArrayHasKey('Odesílání e-mailů bez SMTP (funkce mail())', $byLabel);
        } finally {
            @rmdir($dir . '/api/var');
            @rmdir($dir . '/api');
            @unlink($dir . '/blocker');
            @rmdir($dir);
        }
    }

    public function testNoMailFunctionOnlyWarns(): void
    {
        $ok = ['label' => 'PHP', 'ok' => true, 'detail' => ''];
        self::assertTrue(Installer::allOk([$ok, ['label' => 'mail()', 'ok' => false, 'detail' => '', 'optional' => true]]), 'SMTP can be set in the admin later');
        self::assertFalse(Installer::allOk([$ok, ['label' => 'media/', 'ok' => false, 'detail' => '']]));
    }

    public function testSenderIsOnTheWebsitesOwnDomain(): void
    {
        self::assertSame('objednavky@pekarna-novak.cz', Installer::senderFor('https://www.pekarna-novak.cz'));
        self::assertSame('objednavky@obchod.pekarna.cz', Installer::senderFor('https://obchod.pekarna.cz'));
    }
}
