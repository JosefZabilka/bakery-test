<?php

declare(strict_types=1);

namespace Bakery\Http\Action;

use Bakery\Auth\StaffSession;
use Bakery\Http\ApiError;
use Bakery\Http\Json;
use Bakery\Pickup\PickupCalendar;
use Bakery\Production\ProgressActor;
use Bakery\Services;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;

/**
 * Admin side of phase 5: Velké objednávky (V01–V06), split into parts, item ticks and part
 * done/reopen from the admin. Permissions sit on the routes (production.view / production.manage).
 */
final class ProductionActions
{
    public function __construct(private readonly Services $services) {}

    /** GET /admin/large-orders?date= (default today) */
    public function largeOrders(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $date = $request->getQueryParams()['date'] ?? null;
        $day = $date === null ? $this->services->calendar()->today() : PickupCalendar::parseDate($date);

        return Json::respond($response, $this->services->production()->largeOrders($day));
    }

    /** @param array<string, string> $args */
    public function saveParts(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $production = $this->services->orderParts()->replace(
            (int) $args['id'],
            Json::body($request),
            $this->staff($request),
            Json::ip($request),
            $this->services->calendar()->rules(),
        );

        return Json::respond($response, ['production' => $production]);
    }

    /** @param array<string, string> $args */
    public function itemStatus(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $actor = ProgressActor::staff($this->staff($request)->userId, Json::ip($request));

        return Json::respond($response, $this->services->progress()->setByStaff((int) $args['id'], Json::body($request), $actor));
    }

    /** @param array<string, string> $args */
    public function partAction(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $actor = ProgressActor::staff($this->staff($request)->userId, Json::ip($request));

        return Json::respond($response, $this->services->progress()->partAction((int) $args['id'], $args['action'], Json::body($request), $actor));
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
