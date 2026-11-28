<?php

declare(strict_types=1);

namespace Bakery\Account;

use Bakery\Mail\EmailLayout;
use Bakery\Mail\EmailMessage;
use Bakery\Mail\Outbox;
use Bakery\Support\Settings;

/**
 * E01 (verify e-mail) and E06 (new password) in the shared v6 layout. The final copy
 * from the Figma templates comes with the phase 3 e-mail task; the links are final.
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
        $subject = $welcome ? 'Vítejte – ověřte prosím svůj e-mail' : 'Ověřte svůj e-mail';
        $rendered = (new EmailLayout($shop))->render(
            $subject,
            'Odkaz platí 24 hodin.',
            $welcome ? 'Vítejte, účet je připravený' : 'Ověřte svůj e-mail',
            [
                'Dobrý den, ' . $name . ',',
                $welcome
                    ? 'děkujeme za registraci. Účet můžete používat hned, jen prosím potvrďte, že e-mail patří vám.'
                    : 'potvrďte prosím, že tento e-mail patří vám.',
            ],
            ['label' => 'Ověřit e-mail', 'url' => $this->verifyUrl($token)],
            'Odkaz platí 24 hodin. Pokud jste si účet nezakládali, e-mail ignorujte.',
        );
        $this->outbox->enqueue(new EmailMessage('E01', $email, $name, $subject, $rendered['html'], $rendered['text']));
    }

    public function passwordReset(string $email, string $name, string $token): void
    {
        $shop = $this->settings->shop();
        $subject = 'Nové heslo k účtu';
        $rendered = (new EmailLayout($shop))->render(
            $subject,
            'Odkaz platí 60 minut a jde použít jen jednou.',
            'Nastavte si nové heslo',
            [
                'Dobrý den, ' . $name . ',',
                'někdo (nejspíš vy) požádal o nové heslo k vašemu účtu na webu ' . $shop['shopName'] . '. Heslo nastavíte tlačítkem níže.',
            ],
            ['label' => 'Nastavit nové heslo', 'url' => $this->resetUrl($token)],
            'Odkaz platí 60 minut a jde použít jen jednou. Pokud jste o nové heslo nežádali, e-mail ignorujte, heslo zůstává beze změny.',
        );
        $this->outbox->enqueue(new EmailMessage('E06', $email, $name, $subject, $rendered['html'], $rendered['text']));
    }
}
