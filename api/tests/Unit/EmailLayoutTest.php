<?php

declare(strict_types=1);

namespace Bakery\Tests\Unit;

use Bakery\Mail\EmailLayout;
use PHPUnit\Framework\TestCase;

final class EmailLayoutTest extends TestCase
{
    public function testRendersV6LayoutWithEscapingAndPlainText(): void
    {
        $layout = new EmailLayout(['shopName' => 'Pekárna U Lípy', 'address' => 'Lipová 12', 'phone' => '+420 601 234 567', 'webUrl' => 'https://pekarnaulipy.cz']);
        $out = $layout->render('Předmět', 'Náhled', 'Nadpis', ['Dobrý den, <b>Jano</b>,'], ['label' => 'Nastavit nové heslo', 'url' => 'https://x.cz/a?b=1&c=2'], 'Poznámka');

        self::assertStringContainsString('<html lang="cs"', $out['html']);
        self::assertStringContainsString('name="color-scheme" content="light only"', $out['html'], 'light only, no auto-invert');
        self::assertStringNotContainsString('prefers-color-scheme', $out['html']);
        self::assertStringContainsString('v:roundrect', $out['html'], 'bulletproof button for Outlook');
        self::assertStringContainsString('max-width:600px', $out['html']);
        self::assertStringContainsString('Dobrý den, &lt;b&gt;Jano&lt;/b&gt;,', $out['html']);
        self::assertStringContainsString('href="https://x.cz/a?b=1&amp;c=2"', $out['html']);
        self::assertStringContainsString('href="tel:+420601234567"', $out['html']);
        self::assertStringContainsString('Nastavit nové heslo: https://x.cz/a?b=1&c=2', $out['text']);
        self::assertStringNotContainsString('<td', $out['text']);
        self::assertStringContainsString('Dobrý den, <b>Jano</b>,', $out['text'], 'plain text is not HTML-escaped');
    }

    public function testImagesNeedAnAssetBaseAndStayOutOfThePlainText(): void
    {
        $shop = ['shopName' => 'Pekárna U Lípy', 'address' => 'Lipová 12', 'phone' => '+420 601 234 567', 'webUrl' => 'https://pekarnaulipy.cz'];
        $hero = [['type' => 'image', 'file' => 'hero-bread.jpg', 'alt' => 'Chléb „na pultu“']];
        $blocks = [['type' => 'text', 'text' => 'Druhý odstavec']];

        $with = (new EmailLayout($shop, 'http://localhost:5180/'))->render('S', 'P', 'Nadpis', ['Text'], null, null, $blocks, [], $hero, 'Proč to přišlo.');
        self::assertStringContainsString('<img src="http://localhost:5180/email/logo.png" width="156" height="52" alt="Pekárna U Lípy"', $with['html']);
        self::assertStringContainsString('src="http://localhost:5180/email/hero-bread.jpg" width="600" height="260" alt="Chléb „na pultu“"', $with['html']);
        self::assertLessThan(strpos($with['html'], '<h1'), strpos($with['html'], 'hero-bread.jpg'), 'hero above the heading');
        self::assertStringContainsString('Proč to přišlo.<br>', $with['html']);
        self::assertStringContainsString("Text\n\nDruhý odstavec", $with['text']);
        self::assertStringContainsString("Proč to přišlo.\nhttps://pekarnaulipy.cz", $with['text']);
        self::assertStringNotContainsString('hero-bread', $with['text']);

        $without = (new EmailLayout($shop))->render('S', 'P', 'Nadpis', ['Text'], null, null, [], [], $hero);
        self::assertStringNotContainsString('<img', $without['html'], 'no asset base: text wordmark, no photos');
        self::assertStringContainsString('text-decoration:none;">Pekárna U Lípy</a>', $without['html']);
    }
}
