<?php

declare(strict_types=1);

namespace Bakery\Mail;

use Bakery\Http\ApiError;
use Bakery\Reservations\ReservationRepository;
use Bakery\Support\Database;

/**
 * Zprávy (G01/G02 as the e-mail log): every e-mail of the outbox with its state.
 * queued = waiting or retrying, sent, simulated (sent to the local catcher), failed
 * (gave up after 5 attempts), cancelled (withdrawn by an undo).
 */
final class EmailLog
{
    public const PER_PAGE = 25;
    public const STATUSES = ['queued', 'sent', 'simulated', 'failed', 'cancelled'];

    public function __construct(private readonly \PDO $pdo, private readonly EmailTemplates $templates) {}

    /**
     * @param array<string, mixed> $query status, q, template, page
     * @return array<string, mixed>
     */
    public function list(array $query): array
    {
        $simulation = $this->templates->sendingMode() === 'simulation';
        $status = is_string($query['status'] ?? null) && $query['status'] !== '' ? $query['status'] : null;
        if ($status !== null && !in_array($status, self::STATUSES, true)) {
            throw ApiError::validation(['status' => 'Neznámý stav.']);
        }
        $page = max(1, (int) ($query['page'] ?? 1));
        $where = ['1 = 1'];
        $params = [];
        $q = is_string($query['q'] ?? null) ? mb_substr(trim($query['q']), 0, 100) : '';
        if ($q !== '') {
            $like = '%' . addcslashes($q, '%_\\') . '%';
            $where[] = '(o.to_email LIKE ? OR o.to_name LIKE ? OR o.subject LIKE ?)';
            array_push($params, $like, $like, $like);
        }
        $template = is_string($query['template'] ?? null) && $query['template'] !== '' ? $query['template'] : null;
        if ($template !== null) {
            $outbox = EmailTemplates::TEMPLATES[$template]['outbox'] ?? [$template];
            $where[] = 'o.template IN (' . Database::placeholders($outbox) . ')';
            array_push($params, ...$outbox);
        }

        // Counts per state for the filter chips (before the state filter).
        $counts = array_fill_keys(self::STATUSES, 0);
        foreach (Database::all($this->pdo, 'SELECT o.status, COUNT(*) AS n FROM email_outbox o WHERE ' . implode(' AND ', $where) . ' GROUP BY o.status', $params) as $c) {
            $counts[self::state((string) $c['status'], $simulation)] += (int) $c['n'];
        }
        if ($status !== null) {
            $db = match ($status) {
                'queued' => ['pending', 'sending'],
                'sent', 'simulated' => ($status === 'simulated') === $simulation ? ['sent'] : [],
                default => [$status],
            };
            if ($db === []) {
                $where[] = '0 = 1';
            } else {
                $where[] = 'o.status IN (' . Database::placeholders($db) . ')';
                array_push($params, ...$db);
            }
        }
        $sql = 'FROM email_outbox o WHERE ' . implode(' AND ', $where);
        $total = (int) Database::run($this->pdo, 'SELECT COUNT(*) ' . $sql, $params)->fetchColumn();
        $rows = Database::all($this->pdo, 'SELECT o.id, o.template, o.to_email, o.to_name, o.subject, o.status, o.attempts, o.last_error,
            o.created_at, o.sent_at, o.next_attempt_at ' . $sql . ' ORDER BY o.id DESC LIMIT ' . self::PER_PAGE . ' OFFSET ' . (($page - 1) * self::PER_PAGE), $params);

        return [
            'messages' => array_map(static fn(array $r): array => [
                'id' => (int) $r['id'],
                'template' => $r['template'],
                'templateName' => EmailTemplates::name((string) $r['template']),
                'to' => ['email' => $r['to_email'], 'name' => $r['to_name']],
                'subject' => $r['subject'],
                'status' => self::state((string) $r['status'], $simulation),
                'attempts' => (int) $r['attempts'],
                'error' => $r['last_error'],
                'createdAt' => ReservationRepository::iso((string) $r['created_at']),
                'sentAt' => ReservationRepository::iso($r['sent_at'] === null ? null : (string) $r['sent_at']),
                'nextAttemptAt' => in_array($r['status'], ['pending', 'sending'], true) ? ReservationRepository::iso((string) $r['next_attempt_at']) : null,
            ], $rows),
            'counts' => $counts + ['total' => array_sum($counts)],
            'total' => $total,
            'page' => $page,
            'perPage' => self::PER_PAGE,
            'hasMore' => $page * self::PER_PAGE < $total,
            'sending' => ['mode' => $this->templates->sendingMode()],
        ];
    }

    private static function state(string $db, bool $simulation): string
    {
        return match ($db) {
            'pending', 'sending' => 'queued',
            'sent' => $simulation ? 'simulated' : 'sent',
            default => $db,
        };
    }
}
