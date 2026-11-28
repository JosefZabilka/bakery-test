<?php

declare(strict_types=1);

namespace Bakery\Export;

use Bakery\Auth\Permissions;
use Bakery\Auth\StaffSession;
use Bakery\Http\ApiError;
use Bakery\Reservations\ReservationRepository;
use Bakery\Support\Clock;
use Bakery\Support\Database;

/**
 * Export jobs shared by Zákazníci (GDPR ZIP) and Statistiky (XLSX/CSV). The request only
 * queues the job; bin/export-worker.php (cron every minute) builds the file. A job is
 * visible and downloadable only for the staff user who asked for it, until expires_at.
 */
final class ExportJobs
{
    public const TTL_HOURS = 24;
    public const MAX_OPEN_PER_USER = 3;
    private const PERMISSION = ['customer_gdpr' => Permissions::CUSTOMERS_GDPR, 'orders' => Permissions::STATS_EXPORT];

    public function __construct(private readonly \PDO $pdo, private readonly Clock $clock, private readonly ExportStorage $storage) {}

    /**
     * @param array<string, mixed> $params
     * @return array<string, mixed> the job view
     */
    public function create(string $type, array $params, string $format, string $fileName, StaffSession $me): array
    {
        $open = (int) Database::run($this->pdo, "SELECT COUNT(*) FROM export_jobs WHERE requested_by = ? AND status IN ('queued', 'running')", [$me->userId])->fetchColumn();
        if ($open >= self::MAX_OPEN_PER_USER) {
            throw new ApiError(429, 'too_many_exports', 'Už se připravují ' . self::MAX_OPEN_PER_USER . ' exporty. Počkejte, až doběhnou.');
        }
        Database::run($this->pdo, 'INSERT INTO export_jobs (type, params_json, format, status, progress, file_name, requested_by, created_at) VALUES (?, ?, ?, \'queued\', 0, ?, ?, ?)', [
            $type, json_encode($params, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR), $format, $fileName, $me->userId, $this->clock->nowDb(),
        ]);

        return $this->view($this->row((int) $this->pdo->lastInsertId()));
    }

    /** @return array<string, mixed> */
    public function get(int $id, StaffSession $me): array
    {
        return $this->view($this->owned($id, $me));
    }

    /** @return array{path: string, name: string, type: string, size: int} */
    public function download(int $id, StaffSession $me): array
    {
        $job = $this->owned($id, $me);
        if ($job['status'] !== 'done') {
            throw new ApiError(409, 'export_not_ready', 'Export ještě není hotový.');
        }
        if ($this->expired($job) || $job['file_path'] === null || !is_file($this->storage->path((string) $job['file_path']))) {
            throw new ApiError(410, 'export_expired', 'Odkaz na export vypršel. Spusťte export znovu.');
        }

        return [
            'path' => $this->storage->path((string) $job['file_path']),
            'name' => (string) $job['file_name'],
            'type' => match ($job['format']) {
                'zip' => 'application/zip',
                'xlsx' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                default => 'text/csv; charset=utf-8',
            },
            'size' => (int) $job['file_size'],
        ];
    }

    /** @return array<string, mixed> */
    public function row(int $id): array
    {
        $row = Database::run($this->pdo, 'SELECT * FROM export_jobs WHERE id = ?', [$id])->fetch();
        if (!is_array($row)) {
            throw new ApiError(404, 'not_found', 'Export nenalezen.');
        }

        return $row;
    }

    /** @return array<string, mixed> */
    private function owned(int $id, StaffSession $me): array
    {
        $row = $this->row($id);
        // Someone else's export is "not found" (no probing), and the type needs its permission.
        if ((int) $row['requested_by'] !== $me->userId) {
            throw new ApiError(404, 'not_found', 'Export nenalezen.');
        }
        if (!$me->can(self::PERMISSION[(string) $row['type']])) {
            throw new ApiError(403, 'forbidden', 'K této akci nemáte oprávnění.');
        }

        return $row;
    }

    /** @param array<string, mixed> $job */
    private function expired(array $job): bool
    {
        return $job['expires_at'] !== null && new \DateTimeImmutable((string) $job['expires_at'], new \DateTimeZone('UTC')) <= $this->clock->now();
    }

    /**
     * @param array<string, mixed> $job
     * @return array<string, mixed>
     */
    public function view(array $job): array
    {
        $iso = static fn(mixed $v): ?string => ReservationRepository::iso($v === null ? null : (string) $v);
        $expired = $job['status'] === 'done' && $this->expired($job);

        return [
            'id' => (int) $job['id'],
            'type' => $job['type'],
            'format' => $job['format'],
            'status' => $expired ? 'expired' : $job['status'],
            'progress' => (int) $job['progress'],
            'fileName' => $job['file_name'],
            'fileSize' => $job['file_size'] === null ? null : (int) $job['file_size'],
            'error' => $job['error'],
            'createdAt' => $iso($job['created_at']),
            'finishedAt' => $iso($job['finished_at']),
            'expiresAt' => $iso($job['expires_at']),
            'downloadUrl' => $job['status'] === 'done' && !$expired ? '/api/v1/admin/exports/' . $job['id'] . '/download' : null,
        ];
    }
}
