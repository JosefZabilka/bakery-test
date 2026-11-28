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
}
