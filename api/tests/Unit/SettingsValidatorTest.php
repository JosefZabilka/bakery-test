<?php

declare(strict_types=1);

namespace Bakery\Tests\Unit;

use Bakery\Settings\SettingsSchema;
use Bakery\Settings\SettingsValidator;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class SettingsValidatorTest extends TestCase
{
    /** @return iterable<string, array{string, mixed, string}> */
    public static function valid(): iterable
    {
        yield 'zip' => ['address_zip', '616 00', '616 00'];
        yield 'zip digits' => ['address_zip', '61600', '616 00'];
        yield 'phone national' => ['phone', '601 234 567', '+420 601 234 567'];
        yield 'phone 00420' => ['phone', '00420601-234-567', '+420 601 234 567'];
        yield 'phone empty' => ['phone', ' ', ''];
        yield 'ico' => ['legal_ico', '25596641', '25596641'];
        yield 'ico check 0 (r = 1)' => ['legal_ico', '00000060', '00000060'];
        yield 'ico check 1 (r = 0)' => ['legal_ico', '00000001', '00000001'];
        yield 'dic' => ['legal_dic', 'cz 25596641', 'CZ25596641'];
        yield 'accent' => ['brand_accent', '#8c4a22', '#8C4A22'];
        yield 'url' => ['web_url', 'https://www.Pekarna.cz/objednavky/', 'https://www.pekarna.cz/objednavky'];
        yield 'url local http' => ['web_url', 'http://localhost:5180', 'http://localhost:5180'];
        yield 'port as string' => ['smtp_port', '465', '465'];
        yield 'origins' => ['allowed_origins', ['https://A.cz/', 'https://b.cz:8443'], '["https://a.cz","https://b.cz:8443"]'];
        yield 'host' => ['smtp_host', 'SMTP.Seznam.cz', 'smtp.seznam.cz'];
        yield 'text keeps lines' => ['cancel_terms_text', " a\r\nb ", "a\nb"];
    }

    #[DataProvider('valid')]
    public function testValid(string $key, mixed $input, string $stored): void
    {
        $def = SettingsSchema::get($key);
        self::assertNotNull($def);
        self::assertSame($stored, SettingsValidator::normalise($def, $input));
    }

    /** @return iterable<string, array{string, mixed}> */
    public static function invalid(): iterable
    {
        yield 'zip short' => ['address_zip', '6160'];
        yield 'phone foreign' => ['phone', '+421 901 234 567'];
        yield 'ico checksum' => ['legal_ico', '25596642'];
        yield 'ico letters' => ['legal_ico', '2559664a'];
        yield 'dic' => ['legal_dic', 'SK2020'];
        yield 'accent low contrast' => ['brand_accent', '#FFD700'];
        yield 'accent short' => ['brand_accent', '#FFF'];
        yield 'url http' => ['web_url', 'http://pekarna.cz'];
        yield 'url query' => ['web_url', 'https://pekarna.cz/?x=1'];
        yield 'url userinfo' => ['web_url', 'https://a:b@pekarna.cz'];
        yield 'url javascript' => ['web_url', 'javascript:alert(1)'];
        yield 'origin path' => ['allowed_origins', ['https://a.cz/x']];
        yield 'origin port' => ['allowed_origins', ['https://a.cz:99999']];
        yield 'origins map' => ['allowed_origins', ['a' => 'https://a.cz']];
        yield 'enum' => ['smtp_encryption', 'tls'];
        yield 'int' => ['smtp_port', 65536];
        yield 'int float' => ['smtp_port', 25.5];
        yield 'name newline' => ['shop_name', "A\nB"];
        yield 'name required' => ['shop_name', '  '];
        yield 'name array' => ['shop_name', ['x']];
        yield 'too long' => ['about_short', str_repeat('č', 201)];
        yield 'media' => ['logo', 'logo.svg'];
        yield 'email' => ['contact_email', 'a@'];
    }

    #[DataProvider('invalid')]
    public function testInvalid(string $key, mixed $input): void
    {
        $def = SettingsSchema::get($key);
        self::assertNotNull($def);
        $this->expectException(\InvalidArgumentException::class);
        SettingsValidator::normalise($def, $input);
    }

    public function testContrastMatchesWcag(): void
    {
        self::assertEqualsWithDelta(4.54, SettingsValidator::contrastOnWhite('#767676'), 0.01);
        self::assertEqualsWithDelta(6.74, SettingsValidator::contrastOnWhite('#8C4A22'), 0.01, 'Figma hint "6,7 : 1"');
        self::assertEqualsWithDelta(21.0, SettingsValidator::contrastOnWhite('#000000'), 0.01);
    }

    public function testEveryRegistryDefaultIsValidOrEmpty(): void
    {
        foreach (SettingsSchema::all() as $key => $def) {
            self::assertContains($def['group'], SettingsSchema::GROUPS, $key);
            self::assertContains($def['visibility'], ['public', 'admin', 'secret'], $key);
            if ($def['default'] === '' || $def['type'] === 'media' || $def['type'] === 'secret') {
                continue;
            }
            $value = $def['type'] === 'origins' ? json_decode($def['default'], true) : $def['default'];
            self::assertSame($def['default'], SettingsValidator::normalise($def, $value), $key);
        }
    }

    public function testDefaultsNameNoBakery(): void
    {
        $json = (string) json_encode(SettingsSchema::all(), JSON_UNESCAPED_UNICODE);
        self::assertDoesNotMatchRegularExpression('/u lípy|u lipy|ulipy|lipová|žabovřes|herbia|601 234 567/iu', $json);
    }
}
