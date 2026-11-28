<?php

declare(strict_types=1);

namespace Bakery\Http\Action;

use Bakery\Auth\StaffSession;
use Bakery\Http\ApiError;
use Bakery\Http\Json;
use Bakery\Pickup\PickupCalendar;
use Bakery\Services;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;

/** Phase 6 delivery: website rules/address/slots, admin «Doručení» settings, requests and steps. */
final class DeliveryActions
{
    public function __construct(private readonly Services $services) {}

    public function rules(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, ['delivery' => $this->services->delivery()->publicRules()]);
    }

    public function checkAddress(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, $this->services->delivery()->checkAddress(Json::body($request), Json::ip($request)));
    }

    public function slots(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $date = PickupCalendar::parseDate($request->getQueryParams()['date'] ?? null);

        return Json::respond($response, $this->services->delivery()->daySlots($date));
    }

    public function settings(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, $this->services->deliverySettings()->get());
    }

    public function saveSettings(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, $this->services->deliverySettings()->put(Json::body($request), $this->staff($request), Json::ip($request)));
    }

    public function requests(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, $this->services->delivery()->requests($request->getQueryParams()));
    }

    /**
     * POST /admin/reservations/{id}/delivery/{accept|decline|dispatch|delivered}; answers the
     * reservation detail like the other status steps.
     *
     * @param array<string, string> $args
     */
    public function step(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $id = (int) $args['id'];
        $staff = $this->staff($request);
        $ip = Json::ip($request);
        $delivery = $this->services->delivery();
        match ($args['action']) {
            'accept' => $delivery->accept($id, $staff, $ip),
            'decline' => $delivery->decline($id, $this->optionalBody($request), $staff, $ip),
            'dispatch' => $delivery->dispatch($id, $this->optionalBody($request), $staff, $ip),
            'delivered' => $delivery->delivered($id, $staff, $ip),
            default => throw new ApiError(404, 'not_found', 'Nenalezeno.'),
        };

        return Json::respond($response, ['reservation' => (new AdminActions($this->services))->detailFor($id)]);
    }

    /** @return array<string, mixed> */
    private function optionalBody(ServerRequestInterface $request): array
    {
        $body = $request->getParsedBody();

        return is_array($body) ? $body : [];
    }

    private function staff(ServerRequestInterface $request): StaffSession
    {
        $staff = $request->getAttribute('staff');
        if (!$staff instanceof StaffSession) {
            throw new ApiError(401, 'unauthenticated', 'Přihlaste se prosím znovu.');
        }

        return $staff;
    }
}
