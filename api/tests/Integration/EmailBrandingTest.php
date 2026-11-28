<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Reservations\Ics;
use Bakery\Support\Database;
use Bakery\Support\Settings;

/** E-mails carry the bakery from Nastavení, never built-in U Lípy values (goal #32, settings 3a). */
final class EmailBrandingTest extends DatabaseTestCase
{
    public function testAnotherBakerysSettingsShowInTheStaffEmail(): void
    {
        Database::run($this->pdo, "DELETE FROM settings WHERE `key` IN ('shop_name', 'address', 'phone', 'web_url', 'shop_name_genitive', 'shop_name_locative')");
        Database::run($this->pdo, "INSERT INTO settings (`key`, `value`) VALUES ('shop_name', 'Pekařství Novák'), ('shop_name_genitive', 'Pekařství Novák'),
            ('address_street', 'Hlavní 3'), ('phone', '+420 777 000 111'), ('web_url', 'https://novak.example'), ('brand_accent', '#1F6F43')");
        $this->services->settings()->forget();

        $this->request('POST', '/api/v1/admin/auth/forgot-password', ['email' => self::OWNER_EMAIL]);
        $this->services->mailWorker()->runOnce();
        $mail = $this->mailer->sent[0];

        self::assertStringContainsString('do administrace Pekařství Novák. Heslo', $mail->text);
        self::assertStringContainsString('Pekařství Novák, Hlavní 3, +420 777 000 111', $mail->text);
        self::assertStringContainsString('background:#1F6F43;', $mail->html, 'button in the brand colour');
        self::assertStringContainsString('fillcolor="#1F6F43"', $mail->html, 'Outlook button too');
        self::assertStringContainsString('href="https://novak.example"', $mail->html);
        foreach (['U Lípy', 'Lípy', 'pekarnaulipy', '#8C4A22', 'Lipová'] as $bakery) {
            self::assertStringNotContainsString($bakery, $mail->html . $mail->text, $bakery);
        }
    }

    public function testFreshInstallUsesNeutralDefaultsAndLeavesEmptyPartsOut(): void
    {
        $this->pdo->exec('DELETE FROM settings');
        $settings = new Settings($this->pdo);

        self::assertSame(['shopName' => 'Pekárna', 'address' => '', 'phone' => '', 'webUrl' => ''], $settings->shop());
        self::assertSame('#8C4A22', $settings->emailShop()['accent'], 'product default colour');
        self::assertSame(['genitive' => 'Pekárna', 'locative' => 'Pekárna'], $settings->shopNameForms(), 'no declined forms: the name stands in');

        $this->request('POST', '/api/v1/admin/auth/forgot-password', ['email' => self::OWNER_EMAIL]);
        $this->services->mailWorker()->runOnce();
        $mail = $this->mailer->sent[0];
        self::assertStringEndsWith("-- \nPekárna\n", $mail->text, 'no empty address, phone or web in the signature');
        self::assertStringNotContainsString('href=""', $mail->html);
        self::assertStringNotContainsString('href="tel:"', $mail->html);
        self::assertStringNotContainsString(' · ', $mail->html, 'no dangling separators');
    }

    public function testShortWordsInDeclinedFormsKeepTheNoBreakSpace(): void
    {
        $this->pdo->exec("INSERT INTO settings (`key`, `value`) VALUES ('shop_name_locative', 'Pekárně U Mostu') ON DUPLICATE KEY UPDATE `value` = 'Pekárně U Mostu'");

        self::assertSame("Pekárně U\u{00A0}Mostu", (new Settings($this->pdo))->shopNameForms()['locative']);
    }

    public function testCalendarFileTakesItsIdsFromTheSettings(): void
    {
        $row = ['number' => 7, 'pickup_date' => '2026-11-30', 'window_start' => '07:00:00', 'window_end' => '08:00:00', 'item_count' => 2, 'total_czk' => 90];
        $now = new \DateTimeImmutable('2026-11-27 10:00:00');

        $ics = Ics::event($row, ['shopName' => 'Pekařství Novák', 'address' => 'Hlavní 3', 'phone' => '1', 'webUrl' => 'https://novak.example'], $now);
        self::assertStringContainsString("PRODID:-//Pekarstvi Novak//Rezervace//CS\r\n", $ics);
        self::assertStringContainsString("UID:reservation-7@novak.example\r\n", $ics);

        $bare = Ics::event($row, ['shopName' => 'Pekárna', 'address' => '', 'phone' => '', 'webUrl' => ''], $now);
        self::assertStringContainsString("UID:reservation-7@localhost\r\n", $bare);
        self::assertStringNotContainsString('pekarnaulipy', $bare);
    }
}
