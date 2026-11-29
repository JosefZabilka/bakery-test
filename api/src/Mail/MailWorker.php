<?php

declare(strict_types=1);

namespace Bakery\Mail;

use Bakery\Support\Clock;
use Bakery\Support\DatabaseServer;

/**
 * Sends the outbox. Claims due rows with DatabaseServer::lockForClaim() (parallel workers are safe),
 * retries 5× with back-off (1, 5, 15, 60 min) and logs every attempt in email_log.
 */
final class MailWorker
{
    public const MAX_ATTEMPTS = 5;
    /** Delay before attempt 2, 3, 4, 5 (minutes). */
    private const BACKOFF_MINUTES = [1, 5, 15, 60];
    private const STALE_SENDING_MINUTES = 10;

    public function __construct(private readonly \PDO $pdo, private readonly Mailer $mailer, private readonly Clock $clock) {}

    /** @return array{sent: int, failed: int} */
    public function runOnce(int $batch = 20): array
    {
        $now = $this->clock->now();
        // A crashed worker leaves rows in "sending": put them back after 10 minutes.
        $this->pdo->prepare('UPDATE email_outbox SET status = \'pending\' WHERE status = \'sending\' AND next_attempt_at < ?')
            ->execute([$now->modify('-' . self::STALE_SENDING_MINUTES . ' minutes')->format(Clock::DB_FORMAT)]);

        $this->pdo->beginTransaction();
        $stmt = $this->pdo->prepare('SELECT id, template, to_email, to_name, subject, html_body, text_body, attempts
            FROM email_outbox WHERE status = \'pending\' AND next_attempt_at <= ?
            ORDER BY id LIMIT ' . max(1, $batch) . ' ' . DatabaseServer::of($this->pdo)->lockForClaim());
        $stmt->execute([$now->format(Clock::DB_FORMAT)]);
        $rows = $stmt->fetchAll();
        if ($rows !== []) {
            $ids = implode(',', array_map(static fn(array $r): int => (int) $r['id'], $rows));
            $this->pdo->prepare("UPDATE email_outbox SET status = 'sending', next_attempt_at = ? WHERE id IN ({$ids})")
                ->execute([$now->format(Clock::DB_FORMAT)]);
        }
        $this->pdo->commit();

        $result = ['sent' => 0, 'failed' => 0];
        foreach ($rows as $row) {
            $attempt = (int) $row['attempts'] + 1;
            $message = new EmailMessage(
                (string) $row['template'],
                (string) $row['to_email'],
                $row['to_name'] === null ? null : (string) $row['to_name'],
                (string) $row['subject'],
                (string) $row['html_body'],
                (string) $row['text_body'],
            );
            try {
                $this->mailer->send($message);
                $this->pdo->prepare('UPDATE email_outbox SET status = \'sent\', attempts = ?, sent_at = ?, last_error = NULL WHERE id = ?')
                    ->execute([$attempt, $this->clock->nowDb(), $row['id']]);
                $this->log((int) $row['id'], $attempt, 'sent', null);
                $result['sent']++;
            } catch (\Throwable $e) {
                $error = mb_substr($e->getMessage(), 0, 1000);
                $final = $attempt >= self::MAX_ATTEMPTS;
                $next = $this->clock->now()->modify('+' . self::BACKOFF_MINUTES[min($attempt, count(self::BACKOFF_MINUTES)) - 1] . ' minutes');
                $this->pdo->prepare('UPDATE email_outbox SET status = ?, attempts = ?, next_attempt_at = ?, last_error = ? WHERE id = ?')
                    ->execute([$final ? 'failed' : 'pending', $attempt, $next->format(Clock::DB_FORMAT), $error, $row['id']]);
                $this->log((int) $row['id'], $attempt, 'error', $error);
                error_log(sprintf('[mail-worker] outbox #%d attempt %d failed: %s', $row['id'], $attempt, $error));
                $result['failed']++;
            }
        }

        return $result;
    }

    private function log(int $outboxId, int $attempt, string $result, ?string $message): void
    {
        $this->pdo->prepare('INSERT INTO email_log (outbox_id, attempt, result, message, created_at) VALUES (?, ?, ?, ?, ?)')
            ->execute([$outboxId, $attempt, $result, $message, $this->clock->nowDb()]);
    }
}
