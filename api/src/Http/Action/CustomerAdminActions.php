<?php

declare(strict_types=1);

namespace Bakery\Http\Action;

use Bakery\Auth\StaffSession;
use Bakery\Http\Json;
use Bakery\Services;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Slim\Psr7\Factory\StreamFactory;

/** Zákazníci (customers.*) and the shared export jobs (/admin/exports/{id}). */
final class CustomerAdminActions
{
    public function __construct(private readonly Services $services) {}

    public function list(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, $this->services->customerAdmin()->list($request->getQueryParams()));
    }

    /** @param array<string, string> $args */
    public function detail(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        return Json::respond($response, ['customer' => $this->services->customerAdmin()->detail((int) $args['id'])]);
    }

    /** @param array<string, string> $args */
    public function orders(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $page = (int) ($request->getQueryParams()['page'] ?? 1);

        return Json::respond($response, $this->services->customerAdmin()->orders((int) $args['id'], $page));
    }

    /** @param array<string, string> $args */
    public function update(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $id = (int) $args['id'];
        $this->services->customerAdmin()->updateNote($id, Json::body($request), $this->staff($request), Json::ip($request));

        return Json::respond($response, ['customer' => $this->services->customerAdmin()->detail($id)]);
    }

    /** @param array<string, string> $args */
    public function block(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $id = (int) $args['id'];
        $this->services->customerAdmin()->setBlocked($id, $args['action'] === 'block', $this->staff($request), Json::ip($request));

        return Json::respond($response, ['customer' => $this->services->customerAdmin()->detail($id)]);
    }

    /** @param array<string, string> $args */
    public function export(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $id = (int) $args['id'];
        $this->services->customerAdmin()->customer($id);
        $name = 'zakaznik-' . $id . '-osobni-udaje-' . $this->services->calendar()->today()->format('Y-m-d') . '.zip';
        $job = $this->services->exportJobs()->create('customer_gdpr', ['customerId' => $id], 'zip', $name, $this->staff($request));
        $this->services->audit()->record($this->staff($request)->userId, 'customer.export', 'customer', $id, null, ['job' => $job['id']], Json::ip($request));

        return Json::respond($response, ['job' => $job, 'jobId' => $job['id']], 202);
    }

    /** @param array<string, string> $args */
    public function anonymise(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $id = (int) $args['id'];
        $this->services->customerGdpr()->anonymise($id, Json::body($request), $this->staff($request), Json::ip($request));

        return Json::respond($response, ['customer' => $this->services->customerAdmin()->detail($id)]);
    }

    /** @param array<string, string> $args */
    public function delete(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $body = $request->getParsedBody();
        $this->services->customerGdpr()->delete((int) $args['id'], is_array($body) ? $body : [], $this->staff($request), Json::ip($request));

        return $response->withStatus(204);
    }

    /** @param array<string, string> $args */
    public function job(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        return Json::respond($response, ['job' => $this->services->exportJobs()->get((int) $args['id'], $this->staff($request))]);
    }

    /** @param array<string, string> $args */
    public function download(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $file = $this->services->exportJobs()->download((int) $args['id'], $this->staff($request));
        $ascii = preg_replace('/[^A-Za-z0-9._-]/', '_', $file['name']) ?? 'export';

        return $response
            ->withBody((new StreamFactory())->createStreamFromFile($file['path'], 'rb'))
            ->withHeader('Content-Type', $file['type'])
            ->withHeader('Content-Length', (string) $file['size'])
            ->withHeader('Content-Disposition', 'attachment; filename="' . $ascii . '"')
            ->withHeader('Cache-Control', 'no-store')
            ->withHeader('X-Content-Type-Options', 'nosniff');
    }

    private function staff(ServerRequestInterface $request): StaffSession
    {
        $staff = $request->getAttribute('staff');
        \assert($staff instanceof StaffSession);

        return $staff;
    }
}
