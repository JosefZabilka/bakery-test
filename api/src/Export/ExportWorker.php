<?php

declare(strict_types=1);

namespace Bakery\Export;

use Bakery\Stats\StatsFilter;
use Bakery\Support\Clock;
use Bakery\Support\Database;
use Bakery\Support\DatabaseServer;

/**
 * Builds queued exports (bin/export-worker.php, cron every minute next to the mail worker;
 * shared hosting has no long-running workers, Q1). Claims jobs with DatabaseServer::lockForClaim(), so two
 * runs never build the same file, and deletes expired files and rows.
 */
final class ExportWorker
{
    public const STALE_RUNNING_MINUTES = 30;

    public function __construct(
        private readonly \PDO $pdo,
        private readonly Clock $clock,
        private readonly ExportStorage $storage,
        private readonly GdprExportWriter $gdpr,
        private readonly OrdersExportWriter $orders,
        private readonly ExportJobs $jobs,
    ) {}

    /** @return array{done: int, failed: int, purged: int} */
    public function runOnce(int $max = 5): array
    {
        $result = ['done' => 0, 'failed' => 0, 'purged' => $this->purge()];
        for ($i = 0; $i < $max; $i++) {
            $job = $this->claim();
            if ($job === null) {
                break;
            }
            $this->build($job) ? $result['done']++ : $result['failed']++;
        }

        return $result;
    }

    /** @return array<string, mixed>|null */
    private function claim(): ?array
    {
        return Database::transaction($this->pdo, function (): ?array {
            $row = Database::run($this->pdo, "SELECT id FROM export_jobs WHERE status = 'queued' ORDER BY id LIMIT 1 " . DatabaseServer::of($this->pdo)->lockForClaim())->fetch();
            if (!is_array($row)) {
                return null;
            }
            Database::run($this->pdo, "UPDATE export_jobs SET status = 'running', started_at = ?, progress = 5 WHERE id = ?", [$this->clock->nowDb(), $row['id']]);

            return $this->jobs->row((int) $row['id']);
        });
    }

    /** @param array<string, mixed> $job */
    private function build(array $job): bool
    {
        $id = (int) $job['id'];
        $file = $this->storage->newFile((string) $job['format']);
        $path = $this->storage->path($file);
        $progress = function (int $pct) use ($id): void {
            Database::run($this->pdo, 'UPDATE export_jobs SET progress = ? WHERE id = ?', [max(5, min(99, $pct)), $id]);
        };
        try {
            /** @var array<string, mixed> $params */
            $params = json_decode((string) $job['params_json'], true, 8, JSON_THROW_ON_ERROR);
            if ($job['type'] === 'customer_gdpr') {
                $this->gdpr->write((int) $params['customerId'], $path, $progress);
            } else {
                /** @var list<string> $parts */
                $parts = $params['parts'];
                $this->orders->write(StatsFilter::from($params, $this->pdo), $job['format'] === 'xlsx' ? 'xlsx' : 'csv', $parts, $path, $progress);
            }
            chmod($path, 0600);
            $now = $this->clock->now();
            Database::run($this->pdo, "UPDATE export_jobs SET status = 'done', progress = 100, file_path = ?, file_size = ?, finished_at = ?, expires_at = ? WHERE id = ?", [
                $file, (int) filesize($path), $now->format(Clock::DB_FORMAT),
                $now->modify('+' . ExportJobs::TTL_HOURS . ' hours')->format(Clock::DB_FORMAT), $id,
            ]);

            return true;
        } catch (\Throwable $e) {
            if (is_file($path)) {
                unlink($path);
            }
            error_log(sprintf('[export-worker] job #%d failed: %s', $id, $e->getMessage()));
            Database::run($this->pdo, "UPDATE export_jobs SET status = 'failed', error = ?, finished_at = ? WHERE id = ?", [
                'Export se nepodařilo připravit. Zkuste to znovu.', $this->clock->nowDb(), $id,
            ]);

            return false;
        }
    }

    /** Expired files and rows go; a job stuck in "running" (crashed worker) fails. */
    private function purge(): int
    {
        $now = $this->clock->now();
        Database::run($this->pdo, "UPDATE export_jobs SET status = 'failed', error = 'Export se nepodařilo připravit. Zkuste to znovu.', finished_at = ?
            WHERE status = 'running' AND started_at < ?", [$now->format(Clock::DB_FORMAT), $now->modify('-' . self::STALE_RUNNING_MINUTES . ' minutes')->format(Clock::DB_FORMAT)]);
        $rows = Database::all($this->pdo, "SELECT id, file_path FROM export_jobs
            WHERE (status = 'done' AND expires_at <= ?) OR (status = 'failed' AND created_at <= ?)", [
            $now->format(Clock::DB_FORMAT), $now->modify('-' . ExportJobs::TTL_HOURS . ' hours')->format(Clock::DB_FORMAT),
        ]);
        foreach ($rows as $row) {
            $this->storage->delete($row['file_path'] === null ? null : (string) $row['file_path']);
            Database::run($this->pdo, 'DELETE FROM export_jobs WHERE id = ?', [$row['id']]);
        }

        return count($rows);
    }
}
