<?php

declare(strict_types=1);

namespace Bakery\Mail;

use PHPMailer\PHPMailer\Exception as MailerException;
use PHPMailer\PHPMailer\PHPMailer;

/**
 * Sends through PHPMailer, the way MailServer says: SMTP (.env or «E-maily › Odesílání»), or
 * without SMTP the hosting's mail() / sendmail. In development it points at Mailpit
 * (127.0.0.1:1025), nothing leaves the machine. Every failure throws with the reason, so the
 * worker logs it (email_log + error_log) and retries, and the admin shows it.
 */
final class PhpMailerTransport implements Mailer
{
    public function __construct(private readonly MailServer $server) {}

    public function send(EmailMessage $message): void
    {
        $server = $this->server->resolve();
        $mail = new PHPMailer(true);
        match ($server['transport']) {
            'smtp' => $this->smtp($mail, $server),
            'mail' => $mail->isMail(),
            'sendmail' => $this->sendmail($mail),
            default => throw new \RuntimeException('Odesílání e-mailů není nastavené: chybí server SMTP a hosting nemá funkci mail() ani sendmail.'),
        };
        $mail->CharSet = PHPMailer::CHARSET_UTF8;
        $mail->Encoding = PHPMailer::ENCODING_QUOTED_PRINTABLE;
        if ($server['from'] === '') {
            throw new \RuntimeException('Chybí e-mail odesílatele (Nastavení › E-maily › Odesílání).');
        }
        // setFrom() also sets the envelope sender (Return-Path, mail() -f): SPF checks that domain.
        $mail->setFrom($server['from'], $server['fromName']);
        $mail->addAddress($message->toEmail, $message->toName ?? '');
        $mail->Subject = $message->subject;
        $mail->isHTML(true);
        $mail->Body = $message->html;
        $mail->AltBody = $message->text;
        if ($server['transport'] === 'smtp') {
            $mail->send();

            return;
        }
        $this->sendLocal($mail, $server['transport']);
    }

    /** @param array{host: string, port: int, user: string, pass: string, encryption: string} $server */
    private function smtp(PHPMailer $mail, array $server): void
    {
        $mail->isSMTP();
        $mail->Host = $server['host'];
        $mail->Port = $server['port'];
        $mail->Timeout = 10;
        if ($server['user'] !== '') {
            $mail->SMTPAuth = true;
            $mail->Username = $server['user'];
            $mail->Password = $server['pass'];
        }
        if ($server['encryption'] !== '') {
            $mail->SMTPSecure = $server['encryption'];
        } else {
            $mail->SMTPAutoTLS = false;
        }
    }

    private function sendmail(PHPMailer $mail): void
    {
        $mail->isSendmail();
        $mail->Sendmail = LocalMail::sendmailBinary() ?? LocalMail::DEFAULT_SENDMAIL;
    }

    /**
     * mail()/sendmail only say "it failed": add PHP's last warning so the log and the admin
     * show the hosting's reason (e.g. "mail() has been disabled", a sendmail exit code).
     */
    private function sendLocal(PHPMailer $mail, string $transport): void
    {
        error_clear_last();
        try {
            $mail->send();
        } catch (MailerException $e) {
            $php = error_get_last()['message'] ?? '';
            $what = $transport === 'mail' ? 'Funkce mail() hostingu' : 'Sendmail hostingu';
            throw new \RuntimeException(trim("{$what} e-mail nepřijala: {$e->getMessage()} {$php}"), 0, $e);
        }
    }
}
