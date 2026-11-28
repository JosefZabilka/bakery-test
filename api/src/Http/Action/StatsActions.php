<?php

declare(strict_types=1);

namespace Bakery\Http\Action;

use Bakery\Auth\StaffSession;
use Bakery\Export\OrdersExportWriter;
use Bakery\Http\ApiError;
use Bakery\Http\Json;
use Bakery\Services;
use Bakery\Stats\StatsFilter;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;

/** Statistiky objednávek (stats.view; export stats.export). */
final class StatsActions
{
    public function __construct(private readonly Services $services) {}

    public function summary(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, $this->services->stats()->summary($this->filter($request->getQueryParams())));
    }

    public function series(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $query = $request->getQueryParams();

        return Json::respond($response, $this->services->stats()->series($this->filter($query), (string) ($query['metric'] ?? 'revenue')));
    }

    public function topProducts(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $query = $request->getQueryParams();

        return Json::respond($response, $this->services->stats()->topProducts($this->filter($query), (string) ($query['by'] ?? 'revenue'), (int) ($query['limit'] ?? 6)));
    }

    public function heatmap(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, $this->services->stats()->heatmap($this->filter($request->getQueryParams())));
    }

    public function largeOrders(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $query = $request->getQueryParams();

        return Json::respond($response, $this->services->stats()->largeOrders($this->filter($query), (int) ($query['page'] ?? 1)));
    }

    /** POST /admin/stats/export {from, to, fulfilment, category, format: xlsx|csv, parts: [orders, items, daily]} */
    public function export(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $body = Json::body($request);
        $filter = $this->filter($body);
        $format = $body['format'] ?? null;
        $parts = $body['parts'] ?? null;
        $fields = [];
        if (!in_array($format, ['xlsx', 'csv'], true)) {
            $fields['format'] = 'Formát je XLSX nebo CSV.';
        }
        if (!is_array($parts) || $parts === [] || array_diff($parts, OrdersExportWriter::PARTS) !== []) {
            $fields['parts'] = 'Vyberte, co exportovat.';
        }
        if ($fields !== []) {
            throw ApiError::validation($fields);
        }
        // Keep the canonical order of the parts (sheets/files).
        $parts = array_values(array_intersect(OrdersExportWriter::PARTS, $parts));
        if ($this->services->stats()->count($filter) === 0) {
            throw new ApiError(409, 'no_orders', 'Ve zvoleném období nejsou žádné objednávky.');
        }
        $stored = $format === 'csv' && count($parts) > 1 ? 'zip' : $format;
        $name = 'objednavky-' . $filter->from->format('Y-m-d') . '-az-' . $filter->to->format('Y-m-d') . '.' . $stored;
        $staff = $this->staff($request);
        $job = $this->services->exportJobs()->create('orders', $filter->toArray() + ['parts' => $parts], $stored, $name, $staff);
        $this->services->audit()->record($staff->userId, 'stats.export', 'export_job', $job['id'], null, $filter->toArray() + ['format' => $stored, 'parts' => $parts], Json::ip($request));

        return Json::respond($response, ['job' => $job, 'jobId' => $job['id']], 202);
    }

    /** @param array<string, mixed> $input */
    private function filter(array $input): StatsFilter
    {
        return StatsFilter::from($input, $this->services->pdo());
    }

    private function staff(ServerRequestInterface $request): StaffSession
    {
        $staff = $request->getAttribute('staff');
        \assert($staff instanceof StaffSession);

        return $staff;
    }
}
