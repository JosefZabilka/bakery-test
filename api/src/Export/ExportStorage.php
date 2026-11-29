<?php

declare(strict_types=1);

namespace Bakery\Export;

use Bakery\Support\Database;

/**
 * Export files live in EXPORT_DIR (default api/var/exports), outside the web root
 * (api/public), under random names; only GET /admin/exports/{id}/download serves them.
 */
final class ExportStorage
{
    public function __construct(private readonly \PDO $pdo, private readonly string $dir) {}

    public function dir(): string
    {
        if (!is_dir($this->dir) && !mkdir($this->dir, 0700, true) && !is_dir($this->dir)) {
            throw new \RuntimeException('Cannot create the export directory');
        }

        return $this->dir;
    }

    public function newFile(string $extension): string
    {
        return bin2hex(random_bytes(16)) . '.' . $extension;
    }

    public function path(string $file): string
    {
        // Stored names are ours (hex + extension); refuse anything else.
        if (preg_match('/^[a-f0-9]{32}\.(zip|xlsx|csv)$/', $file) !== 1) {
            throw new \RuntimeException('Bad export file name');
        }

        return $this->dir() . '/' . $file;
    }

    public function delete(?string $file): void
    {
        if ($file !== null && $file !== '') {
            $path = $this->path($file);
            if (is_file($path)) {
                unlink($path);
            }
        }
    }

    /** GDPR exports of a customer that is being anonymised or deleted: files and rows. */
    public function deleteCustomerExports(int $customerId): void
    {
        // Filtered in PHP: JSON_EXTRACT does not exist on MySQL 5.6, and GDPR export rows are few.
        $rows = Database::all($this->pdo, "SELECT id, file_path, params_json FROM export_jobs WHERE type = 'customer_gdpr'");
        foreach ($rows as $row) {
            $params = json_decode((string) $row['params_json'], true);
            if (!is_array($params) || (int) ($params['customerId'] ?? 0) !== $customerId) {
                continue;
            }
            $this->delete($row['file_path'] === null ? null : (string) $row['file_path']);
            Database::run($this->pdo, 'DELETE FROM export_jobs WHERE id = ?', [$row['id']]);
        }
    }
}
