<?php

declare(strict_types=1);

namespace Bakery\Mail;

use PHPMailer\PHPMailer\PHPMailer;

/**
 * SMTP via PHPMailer, server from MailServer (.env or «E-maily › Odesílání»). In development it
 * points at Mailpit (127.0.0.1:1025), nothing leaves the machine.
 */
final class PhpMailerTransport implements Mailer
{
    public function __construct(private readonly MailServer $server) {}

    public function send(EmailMessage $message): void
    {
        $server = $this->server->resolve();
        if ($server['host'] === '') {
            throw new \RuntimeException('Odesílání e-mailů není nastavené (chybí server SMTP).');
        }
        $mail = new PHPMailer(true);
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
        $mail->CharSet = PHPMailer::CHARSET_UTF8;
        $mail->Encoding = PHPMailer::ENCODING_QUOTED_PRINTABLE;
        $mail->setFrom($server['from'], $server['fromName']);
        $mail->addAddress($message->toEmail, $message->toName ?? '');
        $mail->Subject = $message->subject;
        $mail->isHTML(true);
        $mail->Body = $message->html;
        $mail->AltBody = $message->text;
        $mail->send();
    }
}
