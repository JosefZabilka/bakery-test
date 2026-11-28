<?php

declare(strict_types=1);

namespace Bakery\Account;

use Bakery\Mail\EmailLayout;
use Bakery\Mail\EmailMessage;
use Bakery\Mail\Outbox;
use Bakery\Support\Settings;

/**
 * E01 Vítejte – ověření e-mailu and E06 Obnovení hesla: v6 templates (Figma 75:9993, 75:10513;
 * texts in outputs/t1049/emails-spec.md). No automatic vocative, so no name in the greeting.
 * E01 follows Q4: the account works at once, the link only confirms the e-mail.
 */
final class CustomerAuthEmails
{
    public function __construct(
        private readonly Outbox $outbox,
        private readonly Settings $settings,
        private readonly string $webUrl,
    ) {}

    public function verifyUrl(string $token): string
    {
        return rtrim($this->webUrl, '/') . '/ucet/overeni-emailu#token=' . rawurlencode($token);
    }

    public function resetUrl(string $token): string
    {
        return rtrim($this->webUrl, '/') . '/ucet/nove-heslo#token=' . rawurlencode($token);
    }

    public function verification(string $email, string $name, string $token, bool $welcome): void
    {
        $shop = $this->settings->shop();
        $subject = 'Ověřte svůj e-mail – ' . $shop['shopName'];
        $rendered = $this->layout()->render(
            $subject,
            $welcome ? 'Jedno kliknutí a máte hotovo. Chléb si můžete rezervovat už teď.' : 'Jedno kliknutí a máte hotovo.',
            $welcome ? 'Vítejte' : 'Ověřte svůj e-mail',
            [$welcome
                ? 'Děkujeme za registraci. Účet můžete používat hned, jen prosím potvrďte, že adresa patří vám.'
                : "Dobrý den, potvrďte prosím, že adresa {$email} patří vám."],
            ['label' => 'Ověřit e-mail', 'url' => $this->verifyUrl($token)],
            'Odkaz platí 24 hodin. Neregistrovali jste se? E-mail smažte, adresa zůstane neověřená.',
            beforeHeading: $welcome ? [['type' => 'image', 'file' => 'hero-bread.jpg', 'alt' => 'Čerstvý kváskový chléb na pultu pekárny']] : [],
            footerNote: $this->footerNote(),
        );
        $this->outbox->enqueue(new EmailMessage('E01', $email, $name, $subject, $rendered['html'], $rendered['text']));
    }

    public function passwordReset(string $email, string $name, string $token): void
    {
        $subject = 'Nové heslo k účtu v ' . $this->settings->shopNameForms()['locative'];
        $rendered = $this->layout()->render(
            $subject,
            'Odkaz platí 60 minut.',
            'Nastavte si nové heslo',
            ["Dobrý den, přišla nám žádost o\u{00A0}nové heslo k\u{00A0}účtu {$email}."],
            ['label' => 'Nastavit nové heslo', 'url' => $this->resetUrl($token)],
            "Odkaz platí 60 minut a\u{00A0}jen jednou. Nežádali jste o\u{00A0}něj? E-mail smažte, heslo zůstává.",
            footerNote: $this->footerNote(),
        );
        $this->outbox->enqueue(new EmailMessage('E06', $email, $name, $subject, $rendered['html'], $rendered['text']));
    }

    private function layout(): EmailLayout
    {
        return new EmailLayout($this->settings->emailShop(), $this->webUrl);
    }

    private function footerNote(): string
    {
        return 'Tento e-mail jste dostali, protože máte účet na webu ' . $this->settings->shopNameForms()['genitive'] . '.';
    }
}
