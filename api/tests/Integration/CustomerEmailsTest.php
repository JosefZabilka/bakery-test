<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Support\Database;

/** Phase 3 e-mails: E01, E06 (v6 copy) and E08 Děkujeme after «Vydat» (held back during the undo). */
final class CustomerEmailsTest extends CustomerTestCase
{
    private const NBSP = "\u{00A0}";

    public function testE01WelcomesWithTheVerifyLinkInTheV6Layout(): void
    {
        $this->registered();
        $mail = $this->outbox('E01')[0];

        self::assertSame('Ověřte svůj e-mail – Pekárna U Lípy', $mail['subject']);
        $html = (string) $mail['html_body'];
        self::assertStringContainsString('<h1 class="h1"', $html);
        self::assertStringContainsString('>Vítejte</h1>', $html);
        self::assertStringContainsString('src="http://localhost:5180/email/hero-bread.jpg"', $html);
        self::assertStringContainsString('alt="Čerstvý kváskový chléb na pultu pekárny"', $html);
        self::assertStringContainsString('src="http://localhost:5180/email/logo.png"', $html);
        self::assertStringContainsString('content="light only"', $html);
        self::assertStringNotContainsString('prefers-color-scheme', $html);
        self::assertStringContainsString('href="http://localhost:5180/ucet/overeni-emailu#token=', $html);
        $text = (string) $mail['text_body'];
        self::assertStringContainsString('Účet můžete používat hned', $text, 'Q4: the account works before verification');
        self::assertStringContainsString('Ověřit e-mail: http://localhost:5180/ucet/overeni-emailu#token=', $text);
        self::assertStringContainsString('Tento e-mail jste dostali, protože máte účet na webu Pekárny U' . self::NBSP . 'Lípy.', $text);
        self::assertStringNotContainsString('<img', $text);

        // Resent link: no welcome, no photo.
        $this->clock->advance('+2 minutes');
        $this->request('POST', '/api/v1/auth/logout');
        $this->request('POST', '/api/v1/auth/resend-verification', ['email' => self::EMAIL]);
        $again = $this->outbox('E01')[1];
        self::assertStringContainsString('>Ověřte svůj e-mail</h1>', (string) $again['html_body']);
        self::assertStringNotContainsString('hero-bread.jpg', (string) $again['html_body']);
    }

    public function testE06NamesTheAccountAndTheSixtyMinuteLink(): void
    {
        $this->registered();
        $this->request('POST', '/api/v1/auth/forgot-password', ['email' => self::EMAIL]);
        $mail = $this->outbox('E06')[0];

        self::assertSame('Nové heslo k účtu v Pekárně U' . self::NBSP . 'Lípy', $mail['subject']);
        $text = (string) $mail['text_body'];
        self::assertStringContainsString('Dobrý den, přišla nám žádost o' . self::NBSP . 'nové heslo k' . self::NBSP . 'účtu jana@example.cz.', $text);
        self::assertStringContainsString('Nastavit nové heslo: http://localhost:5180/ucet/nove-heslo#token=', $text);
        self::assertStringContainsString('Odkaz platí 60 minut a' . self::NBSP . 'jen jednou.', $text);
    }

    public function testE08IsHeldBackDuringTheUndoAndThenSent(): void
    {
        $this->setClockPrague('2026-11-28 09:24');
        $id = $this->reservationId($this->reserve(['date' => '2026-11-29', 'windowId' => $this->windowId('2026-11-29')])['number']);
        Database::run($this->pdo, "UPDATE reservations SET pickup_date = '2026-11-28' WHERE id = ?", [$id]);
        $this->login();
        $this->staff($id, 'hand-over');
        $this->staff($id, 'hand-over'); // a second tap changes nothing

        $mails = $this->outbox('E08');
        self::assertCount(1, $mails);
        self::assertSame('reservation:' . $id, $mails[0]['ref']);
        self::assertSame('Děkujeme za nákup v Pekárně U' . self::NBSP . 'Lípy', $mails[0]['subject']);
        $number = $this->countRows("SELECT number FROM reservations WHERE id = {$id}");
        self::assertStringContainsString("Dobrý den, rezervaci č.\u{00A0}{$number} jste si vyzvedli dnes v\u{00A0}9:24.", (string) $mails[0]['text_body']);
        self::assertStringContainsString('Objednat znovu: http://localhost:5180/nabidka', (string) $mails[0]['text_body']);
        self::assertStringContainsString('protože máte rezervaci v' . self::NBSP . 'Pekárně U' . self::NBSP . 'Lípy.', (string) $mails[0]['text_body']);

        $worker = $this->services->mailWorker();
        self::assertSame(0, $this->sentE08($worker), 'not before the undo has run out');
        $this->clock->advance('+15 minutes');
        self::assertSame(1, $this->sentE08($worker));
    }

    public function testUndoOfVydatWithdrawsE08(): void
    {
        $id = $this->reservationId($this->reserve()['number']);
        $this->login();
        $this->staff($id, 'hand-over');
        self::assertSame('new', $this->staff($id, 'undo')['status']);

        self::assertSame('cancelled', $this->outbox('E08')[0]['status']);
        $this->clock->advance('+20 minutes');
        self::assertSame(0, $this->sentE08($this->services->mailWorker()), 'a withdrawn E08 never leaves');

        // Handed over again later: a fresh E08, said with the day (not «dnes»: pickup is tomorrow).
        $this->staff($id, 'hand-over');
        $mails = $this->outbox('E08');
        self::assertCount(2, $mails);
        self::assertSame('pending', $mails[1]['status']);
        self::assertStringContainsString("jste si vyzvedli pá 27.\u{00A0}11. v\u{00A0}11:20.", (string) $mails[1]['text_body']);
    }

    public function testE08CanBeSwitchedOffAndNeedsAnEmail(): void
    {
        $this->login();
        $phone = $this->request('POST', '/api/v1/admin/reservations', [
            'date' => self::SAT, 'windowId' => $this->windowId(self::SAT),
            'items' => [['productId' => $this->bread, 'qty' => 1]],
            'customer' => ['name' => 'Karel Telefon', 'phone' => '777 123 456'],
        ]);
        $this->staff((int) $this->json($phone)['reservation']['id'], 'hand-over');
        self::assertCount(0, $this->outbox('E08'), 'phone order without an e-mail');

        Database::run($this->pdo, "INSERT INTO settings (`key`, `value`) VALUES ('email_e08_enabled', '0')");
        $this->services->settings()->forget();
        $this->staff($this->reservationId($this->reserve()['number']), 'hand-over');
        self::assertCount(0, $this->outbox('E08'), 'switched off');
    }

    public function testE08CarriesTheSeasonalPromoWhenSet(): void
    {
        $promo = "Od čtvrtka 3.\u{00A0}12. pečeme vánočky. Rezervujte si je dopředu, v\u{00A0}sobotu bývají brzy pryč.";
        Database::run($this->pdo, "INSERT INTO settings (`key`, `value`) VALUES ('email_e08_promo', ?), ('email_e08_promo_image', 'vanocka.jpg'), ('email_e08_promo_alt', 'Vánočka z Pekárny U Lípy')", [$promo]);
        $this->login();
        $this->staff($this->reservationId($this->reserve()['number']), 'hand-over');

        $html = (string) $this->outbox('E08')[0]['html_body'];
        self::assertStringContainsString('src="http://localhost:5180/email/vanocka.jpg"', $html);
        self::assertStringContainsString('alt="Vánočka z Pekárny U Lípy"', $html);
        self::assertStringContainsString(htmlspecialchars($promo, ENT_QUOTES | ENT_HTML5), $html);
        self::assertLessThan(strpos($html, 'Objednat znovu'), strpos($html, 'pečeme vánočky'), 'promo above the button');
    }

    public function testE02AndE07OfAnAccountHolderCarryTheSignedLinks(): void
    {
        $this->registered();
        $r = $this->reserve();
        $mail = (string) $this->outbox('E02')[0]['text_body'];
        self::assertMatchesRegularExpression('#Zobrazit objednávku: http://localhost:5180/o/' . $r['number'] . '\?t=k1\.[A-Za-z0-9_-]{43}#', $mail);
        self::assertMatchesRegularExpression('#Zrušit objednávku: http://localhost:5180/o/' . $r['number'] . '\?t=k1\.[A-Za-z0-9_-]{43}&zrusit=1#', $mail);
        self::assertStringContainsString('protože máte rezervaci v' . self::NBSP . 'Pekárně U' . self::NBSP . 'Lípy.', $mail);

        $edit = $this->request('PATCH', '/api/v1/me/reservations/' . $r['number'], ['items' => [['productId' => $this->bread, 'qty' => 2]]]);
        self::assertSame(200, $edit->getStatusCode(), (string) $edit->getBody());
        self::assertStringContainsString('Zobrazit objednávku: http://localhost:5180/o/' . $r['number'] . '?t=', (string) $this->outbox('E07')[0]['text_body']);

        $this->request('POST', '/api/v1/me/reservations/' . $r['number'] . '/cancel');
        $cancelled = (string) $this->outbox('E07b')[0]['text_body'];
        self::assertStringContainsString('jste zrušili', $cancelled);
        self::assertStringContainsString('Objednat znovu: http://localhost:5180/nabidka', $cancelled);
    }

    private function sentE08(\Bakery\Mail\MailWorker $worker): int
    {
        $worker->runOnce();

        return count(array_filter($this->mailer->sent, static fn($m): bool => $m->template === 'E08'));
    }

    /** @return array<string, mixed> */
    private function staff(int $id, string $action): array
    {
        $response = $this->request('POST', "/api/v1/admin/reservations/{$id}/{$action}");
        self::assertSame(200, $response->getStatusCode(), (string) $response->getBody());

        return $this->json($response)['reservation'];
    }

    private function reservationId(int $number): int
    {
        return $this->countRows("SELECT id FROM reservations WHERE number = {$number}");
    }
}
