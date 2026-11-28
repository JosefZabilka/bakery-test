<?php

declare(strict_types=1);

namespace Bakery\Mail;

use Bakery\Support\Clock;

/** Queue an e-mail. Call inside the transaction of the business change; the worker sends it. */
final class Outbox
{
    public function __construct(private readonly \PDO $pdo, private readonly Clock $clock) {}

    /**
     * @param string|null $ref business record the e-mail belongs to ("reservation:12"), for withdraw()
     * @param int $delayMinutes hold the e-mail back (e.g. until an undo is no longer possible)
     */
    public function enqueue(EmailMessage $message, ?string $ref = null, int $delayMinutes = 0): int
    {
        $now = $this->clock->now();
        $due = $delayMinutes > 0 ? $now->modify('+' . $delayMinutes . ' minutes') : $now;
        $this->pdo->prepare('INSERT INTO email_outbox (template, ref, to_email, to_name, subject, html_body, text_body, status, attempts, next_attempt_at, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, \'pending\', 0, ?, ?)')->execute([
            $message->template, $ref, $message->toEmail, $message->toName, $message->subject,
            $message->html, $message->text, $due->format(Clock::DB_FORMAT), $now->format(Clock::DB_FORMAT),
        ]);

        return (int) $this->pdo->lastInsertId();
    }

    /** Withdraws e-mails of this template for the record that the worker hasn't picked up yet. Returns how many. */
    public function withdraw(string $ref, string $template): int
    {
        $stmt = $this->pdo->prepare('UPDATE email_outbox SET status = \'cancelled\' WHERE ref = ? AND template = ? AND status = \'pending\' AND attempts = 0');
        $stmt->execute([$ref, $template]);

        return $stmt->rowCount();
    }
}
