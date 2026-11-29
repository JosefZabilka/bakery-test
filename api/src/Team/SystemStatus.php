<?php

declare(strict_types=1);

namespace Bakery\Team;

use Bakery\Mail\EmailTemplates;
use Bakery\Reservations\ReservationRepository;
use Bakery\Support\Clock;
use Bakery\Support\Database;
use Bakery\Support\DatabaseServer;

/**
 * Stav systému (U06/U07 as a read-only page, Q12): the web and the admin share this API,
 * so there is no key or webhook; the page shows whether the API, the database, the mail
 * worker and the export worker are alive, plus the last e-mail and the last web reservation.
 */
final class SystemStatus
{
    /** A due e-mail or export older than this means the cron worker isn't running. */
    public const STALL_MINUTES = 5;

    public function __construct(private readonly \PDO $pdo, private readonly Clock $clock, private readonly EmailTemplates $templates) {}

    /** @return array<string, mixed> */
    public function status(): array
    {
        $now = $this->clock->now();
        $stall = $now->modify('-' . self::STALL_MINUTES . ' minutes')->format(Clock::DB_FORMAT);
        $day = $now->modify('-24 hours')->format(Clock::DB_FORMAT);
        $iso = static fn(mixed $v): ?string => ReservationRepository::iso($v === null || $v === false ? null : (string) $v);

        $mail = Database::run($this->pdo, 'SELECT
                SUM(status IN (\'pending\', \'sending\')) AS queued,
                SUM(status IN (\'pending\', \'sending\') AND next_attempt_at < ?) AS overdue,
                SUM(status = \'failed\' AND created_at > ?) AS failed_24h,
                MAX(sent_at) AS last_sent
            FROM email_outbox', [$stall, $day])->fetch();
        $mail = is_array($mail) ? $mail : [];
        $lastAttempt = Database::run($this->pdo, 'SELECT MAX(created_at) FROM email_log')->fetchColumn();
        $mode = $this->templates->sendingMode();
        $mailState = match (true) {
            $mode === 'off' => 'not_connected',
            (int) ($mail['overdue'] ?? 0) > 0 => 'stalled',
            (int) ($mail['failed_24h'] ?? 0) > 0 => 'errors',
            default => 'ok',
        };

        $exports = Database::run($this->pdo, 'SELECT
                SUM(status = \'queued\') AS queued,
                SUM(status = \'queued\' AND created_at < ?) AS overdue,
                MAX(finished_at) AS last_finished
            FROM export_jobs', [$stall])->fetch();
        $exports = is_array($exports) ? $exports : [];

        $lastWeb = Database::run($this->pdo, 'SELECT number, created_at FROM reservations WHERE channel = \'web\' ORDER BY id DESC LIMIT 1')->fetch();

        return [
            'checkedAt' => $now->setTimezone(new \DateTimeZone('Europe/Prague'))->format(DATE_ATOM),
            'api' => ['state' => 'ok', 'php' => PHP_VERSION],
            'database' => ['state' => 'ok', 'version' => DatabaseServer::of($this->pdo)->name()],
            'mail' => [
                'state' => $mailState,
                'mode' => $mode,
                'queued' => (int) ($mail['queued'] ?? 0),
                'overdue' => (int) ($mail['overdue'] ?? 0),
                'failedLast24h' => (int) ($mail['failed_24h'] ?? 0),
                'lastSentAt' => $iso($mail['last_sent'] ?? null),
                'lastAttemptAt' => $iso($lastAttempt),
            ],
            'exports' => [
                'state' => (int) ($exports['overdue'] ?? 0) > 0 ? 'stalled' : 'ok',
                'queued' => (int) ($exports['queued'] ?? 0),
                'lastFinishedAt' => $iso($exports['last_finished'] ?? null),
            ],
            'web' => [
                'lastReservation' => is_array($lastWeb) ? ['number' => (int) $lastWeb['number'], 'createdAt' => $iso($lastWeb['created_at'])] : null,
            ],
        ];
    }
}
