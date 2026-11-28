<?php

declare(strict_types=1);

namespace Bakery\Support;

use Bakery\Services;

/**
 * E-mails and exports without cron (shared hosting, WORKER_AUTO=1 in api/.env): after an API
 * response has gone out, at most one request a minute runs one pass of the mail and export
 * workers, the same pass as bin/mail-worker.php + bin/export-worker.php and api/cron.php.
 * A request that can't take the lock (another pass running) or comes too early does nothing.
 */
final class AutoWorker
{
    public const INTERVAL_SECONDS = 60;

    /**
     * @param \Closure(): Services $services
     * @param \Closure(): void|null $finishResponse defaults to fastcgi/litespeed_finish_request
     */
    public function __construct(
        private readonly Config $config,
        private readonly string $stampFile,
        private readonly \Closure $services,
        private readonly ?\Closure $finishResponse = null,
    ) {}

    /** True when this call ran a pass. */
    public function afterResponse(?int $now = null): bool
    {
        if (!$this->config->bool('WORKER_AUTO')) {
            return false;
        }
        $now ??= time();
        $handle = @fopen($this->stampFile, 'c+');
        if ($handle === false) {
            return false;
        }
        try {
            if (!flock($handle, LOCK_EX | LOCK_NB)) {
                return false;
            }
            $last = (int) stream_get_contents($handle);
            if ($now - $last < self::INTERVAL_SECONDS) {
                return false;
            }
            ftruncate($handle, 0);
            rewind($handle);
            fwrite($handle, (string) $now);
            fflush($handle);

            $this->finish();
            ignore_user_abort(true);
            if (PHP_SAPI !== 'cli') {
                @set_time_limit(120); // web requests only: in the CLI it would cap the whole process
            }
            try {
                self::pass(($this->services)());
            } catch (\Throwable $e) {
                error_log('auto worker: ' . $e->getMessage());
            }

            return true;
        } finally {
            flock($handle, LOCK_UN);
            fclose($handle);
        }
    }

    /**
     * One pass of both workers (also api/cron.php).
     *
     * @return array{sent: int, failed: int, exportsDone: int, exportsFailed: int, exportsPurged: int}
     */
    public static function pass(Services $services): array
    {
        $mail = $services->mailWorker()->runOnce();
        $services->sessions()->purgeExpired();
        $export = $services->exportWorker()->runOnce();

        return [
            'sent' => $mail['sent'],
            'failed' => $mail['failed'],
            'exportsDone' => $export['done'],
            'exportsFailed' => $export['failed'],
            'exportsPurged' => $export['purged'],
        ];
    }

    /** Lets the visitor go before the pass where the server allows it (PHP-FPM, LiteSpeed). */
    private function finish(): void
    {
        if ($this->finishResponse !== null) {
            ($this->finishResponse)();
        } elseif (function_exists('fastcgi_finish_request')) {
            fastcgi_finish_request();
        } elseif (function_exists('litespeed_finish_request')) {
            litespeed_finish_request();
        }
    }
}
