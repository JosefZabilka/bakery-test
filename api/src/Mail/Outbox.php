<?php

declare(strict_types=1);

namespace Bakery\Mail;

use Bakery\Support\Clock;

/** Queue an e-mail. Call inside the transaction of the business change; the worker sends it. */
final class Outbox
{
    public function __construct(private readonly \PDO $pdo, private readonly Clock $clock) {}

    public function enqueue(EmailMessage $message): int
    {
        $now = $this->clock->nowDb();
        $this->pdo->prepare('INSERT INTO email_outbox (template, to_email, to_name, subject, html_body, text_body, status, attempts, next_attempt_at, created_at)
            VALUES (?, ?, ?, ?, ?, ?, \'pending\', 0, ?, ?)')->execute([
            $message->template, $message->toEmail, $message->toName, $message->subject,
            $message->html, $message->text, $now, $now,
        ]);

        return (int) $this->pdo->lastInsertId();
    }
}
