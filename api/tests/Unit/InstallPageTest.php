<?php

declare(strict_types=1);

namespace Bakery\Tests\Unit;

use Bakery\InstallPage\View;
use PHPUnit\Framework\TestCase;

/** Markup of the browser installer (deploy/ftp/install/view.php, Preloaf design T-1126). */
final class InstallPageTest extends TestCase
{
    private const DIR = __DIR__ . '/../../../deploy/ftp/install';

    public static function setUpBeforeClass(): void
    {
        require_once self::DIR . '/view.php';
    }

    public function testChangesUsesCzechPlural(): void
    {
        self::assertSame('1 změnu', View::changes(1));
        self::assertSame('2 změny', View::changes(2));
        self::assertSame('4 změny', View::changes(4));
        self::assertSame('5 změn', View::changes(5));
        self::assertSame('12 změn', View::changes(12));
        self::assertSame('0 změn', View::changes(0));
    }

    public function testCspAllowsExactlyTheInlineScriptAndSelfHostedFonts(): void
    {
        $csp = View::csp();
        $hash = base64_encode(hash('sha256', View::BUSY_SCRIPT, true));
        self::assertStringContainsString("script-src 'sha256-{$hash}'", $csp);
        self::assertStringContainsString("font-src 'self'", $csp);
        self::assertStringContainsString("default-src 'none'", $csp);
        self::assertStringContainsString("form-action 'self'", $csp);

        $html = View::page('Instalace pekárny', '<p>x</p>', true);
        self::assertStringContainsString('<script>' . View::BUSY_SCRIPT . '</script>', $html);
        self::assertStringNotContainsString('<script>', View::page('Hotovo', '<p>x</p>'));
    }

    public function testPageIsStandaloneLightOnlyAndBranded(): void
    {
        $html = View::page('Instalace pekárny', '<h1>Instalace pekárny</h1>');
        self::assertStringContainsString('<title>Instalace pekárny – Preloaf</title>', $html);
        self::assertStringContainsString('aria-label="Preloaf"', $html);
        self::assertStringNotContainsString('<title>Preloaf</title>', $html, 'the inline logo keeps no second <title>');
        self::assertStringNotContainsString('prefers-color-scheme', $html);
        self::assertDoesNotMatchRegularExpression('#(src|href|url)\(?=?["\']?(https?:)?//#', $html, 'no external assets');
        self::assertStringContainsString('url(fonts/inter-latin-400-normal.woff2)', $html);
    }

    public function testFieldShowsHintOrErrorAndNeverRefillsPasswords(): void
    {
        $values = ['dbName' => 'pek<arna', 'ownerPassword' => 'secret-123456'];

        $ok = View::field($values, [], 'dbName', 'Název databáze', 'text', 'off', 'Nápověda.');
        self::assertStringContainsString('value="pek&lt;arna"', $ok);
        self::assertStringContainsString('aria-describedby="dbName-hint"', $ok);
        self::assertStringContainsString('id="dbName-hint"', $ok);
        self::assertStringNotContainsString('aria-invalid', $ok);
        self::assertStringContainsString(' required', $ok);

        $bad = View::field($values, ['dbName' => 'Vyplňte <název>.'], 'dbName', 'Název databáze', 'text', 'off', 'Nápověda.');
        self::assertStringContainsString('aria-invalid="true"', $bad);
        self::assertStringContainsString('aria-describedby="dbName-err"', $bad);
        self::assertStringContainsString('Vyplňte &lt;název&gt;.', $bad);
        self::assertStringNotContainsString('dbName-hint', $bad, 'the error replaces the hint');

        $pass = View::field($values, [], 'ownerPassword', 'Heslo', 'password-new', 'new-password');
        self::assertStringContainsString('type="password"', $pass);
        self::assertStringContainsString('value=""', $pass);
        self::assertStringNotContainsString(' required', View::field([], [], 'dbPass', 'Heslo k databázi', 'password', 'off'));
    }

    public function testChecksCarryTheirMeaningInText(): void
    {
        $html = View::checks([
            ['label' => 'PHP 8.3', 'ok' => true, 'detail' => 'V pořádku.'],
            ['label' => 'Rozšíření <PHP>', 'ok' => false, 'detail' => 'Chybí: gd.'],
        ]);
        self::assertSame(1, substr_count($html, 'class="check ok"'));
        self::assertSame(1, substr_count($html, 'class="check bad"'));
        self::assertStringContainsString('Splněno: ', $html);
        self::assertStringContainsString('Nesplněno: ', $html);
        self::assertStringContainsString('Rozšíření &lt;PHP&gt;', $html);
    }

    public function testOptionalFailedCheckIsAWarningNotAnError(): void
    {
        $checks = [
            ['label' => 'PHP 8.2+', 'ok' => true, 'detail' => 'V pořádku.'],
            ['label' => 'Odesílání e-mailů bez SMTP', 'ok' => false, 'detail' => 'mail() chybí.', 'optional' => true],
        ];
        $html = View::checks($checks);
        self::assertStringContainsString('<li class="check warn">', $html);
        self::assertStringContainsString('Upozornění: </span>Odesílání e-mailů bez SMTP', $html);
        self::assertStringNotContainsString('check bad', $html);
        self::assertStringContainsString('vše potřebné v pořádku, jedno upozornění', View::checksSummary($checks, true));
        self::assertStringContainsString('Kontrola serveru: vše v pořádku', View::checksSummary([$checks[0]], true));
    }

    public function testCodeBoxAndLinksAreEscaped(): void
    {
        self::assertStringContainsString('<pre>&lt;b&gt;&#039;x&#039;</pre>', View::code("<b>'x'"));
        self::assertStringContainsString('href="/admin/?a=1&amp;b=&quot;"', View::link('/admin/?a=1&b="', 'Přejít'));
    }

    public function testOldPhpPageParsesOnOldSyntaxAndReusesTheStyles(): void
    {
        $src = (string) file_get_contents(self::DIR . '/index.php');
        $check = substr($src, 0, (int) strpos($src, "require __DIR__ . '/app.php';"));
        self::assertDoesNotMatchRegularExpression('/\bfn\s*\(|\?\?|[=(,]\s*\[|::class|match\s*\(/', $check, 'old-PHP part uses no PHP 7+/8 syntax');
        self::assertStringContainsString("'/style.css'", $check);
        self::assertStringContainsString("'/logo.svg'", $check);
    }
}
