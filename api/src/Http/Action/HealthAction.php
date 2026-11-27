<?php

declare(strict_types=1);

namespace Bakery\Http\Action;

use Bakery\Http\Json;
use Bakery\Support\Clock;
use Bakery\Support\Database;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;

final class HealthAction
{
    /** @param \Closure(): \PDO $pdo */
    public function __construct(private readonly \Closure $pdo, private readonly Clock $clock) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        try {
            $pending = (int) Database::run(($this->pdo)(), "SELECT COUNT(*) FROM email_outbox WHERE status IN ('pending', 'sending')")->fetchColumn();
            $db = 'ok';
        } catch (\Throwable $e) {
            error_log('[health] database: ' . $e->getMessage());
            $pending = null;
            $db = 'down';
        }

        return Json::respond($response, [
            'status' => $db === 'ok' ? 'ok' : 'degraded',
            'db' => $db,
            'mailQueue' => $pending,
            'time' => $this->clock->local()->format(DATE_ATOM),
        ], $db === 'ok' ? 200 : 503);
    }
}
