<?php

declare(strict_types=1);

namespace Bakery\Mail;

use Bakery\Support\Config;
use PHPMailer\PHPMailer\PHPMailer;

/** SMTP via PHPMailer. In development it points at Mailpit (127.0.0.1:1025), nothing leaves the machine. */
final class PhpMailerTransport implements Mailer
{
    public function __construct(private readonly Config $config) {}

    public function send(EmailMessage $message): void
    {
        $mail = new PHPMailer(true);
        $mail->isSMTP();
        $mail->Host = $this->config->get('MAIL_HOST');
        $mail->Port = (int) $this->config->get('MAIL_PORT', '1025');
        $mail->Timeout = 10;
        $user = $this->config->get('MAIL_USER', '');
        if ($user !== '') {
            $mail->SMTPAuth = true;
            $mail->Username = $user;
            $mail->Password = $this->config->get('MAIL_PASS', '');
        }
        $encryption = $this->config->get('MAIL_ENCRYPTION', '');
        if ($encryption !== '') {
            $mail->SMTPSecure = $encryption;
        } else {
            $mail->SMTPAutoTLS = false;
        }
        $mail->CharSet = PHPMailer::CHARSET_UTF8;
        $mail->Encoding = PHPMailer::ENCODING_QUOTED_PRINTABLE;
        $mail->setFrom($this->config->get('MAIL_FROM'), $this->config->get('MAIL_FROM_NAME', ''));
        $mail->addAddress($message->toEmail, $message->toName ?? '');
        $mail->Subject = $message->subject;
        $mail->isHTML(true);
        $mail->Body = $message->html;
        $mail->AltBody = $message->text;
        $mail->send();
    }
}
