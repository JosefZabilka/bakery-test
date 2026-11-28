<?php

declare(strict_types=1);

namespace Bakery\Http\Action;

use Bakery\Auth\StaffSession;
use Bakery\Http\Json;
use Bakery\Services;
use Bakery\Team\TeamService;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;

/**
 * Phase 4 settings endpoints: Uživatelé, Role, Dílna, E-maily, Zprávy, Stav systému and
 * the large-order threshold. Permission checks sit on the routes.
 */
final class TeamActions
{
    public function __construct(private readonly Services $services) {}

    public function users(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, $this->services->team()->users($this->staff($request)) + [
            'workshop' => $this->services->workshop()->overview()['device'],
        ]);
    }

    public function invite(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $staff = $this->staff($request);
        $id = $this->services->team()->invite(Json::body($request), $staff, Json::ip($request));

        return Json::respond($response, ['user' => $this->user($id, $staff)], 201);
    }

    /** @param array<string, string> $args */
    public function updateUser(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $staff = $this->staff($request);
        $this->services->team()->update((int) $args['id'], Json::body($request), $staff, Json::ip($request));

        return Json::respond($response, ['user' => $this->user((int) $args['id'], $staff)]);
    }

    /** @param array<string, string> $args */
    public function resendInvite(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $staff = $this->staff($request);
        $this->services->team()->resendInvite((int) $args['id'], $staff, Json::ip($request));

        return Json::respond($response, ['user' => $this->user((int) $args['id'], $staff)]);
    }

    /** @param array<string, string> $args */
    public function invitation(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        return Json::respond($response, ['invitation' => $this->services->team()->invitation($args['token'])]);
    }

    public function roles(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, ['roles' => $this->services->team()->roles(), 'permissions' => TeamService::permissionLabels()]);
    }

    public function workshop(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, $this->services->workshop()->overview());
    }

    public function workshopPin(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $this->services->workshop()->setPin(Json::body($request), $this->staff($request), Json::ip($request));

        return Json::respond($response, $this->services->workshop()->overview());
    }

    public function bakers(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, ['bakers' => $this->services->workshop()->bakers()]);
    }

    public function saveBakers(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, ['bakers' => $this->services->workshop()->saveBakers(Json::body($request), $this->staff($request), Json::ip($request))]);
    }

    public function emailTemplates(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, $this->services->emailTemplates()->list());
    }

    /** @param array<string, string> $args */
    public function updateEmailTemplate(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $templates = $this->services->emailTemplates();
        $row = $templates->update($args['key'], Json::body($request), $this->staff($request), Json::ip($request));

        return Json::respond($response, ['template' => $row, 'allOptionalOff' => $templates->list()['allOptionalOff']]);
    }

    public function emailLog(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, $this->services->emailLog()->list($request->getQueryParams()));
    }

    public function systemStatus(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, $this->services->systemStatus()->status());
    }

    public function largeOrders(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, ['largeOrders' => $this->services->stats()->threshold()]);
    }

    public function saveLargeOrders(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, ['largeOrders' => $this->services->stats()->saveThreshold(Json::body($request), $this->staff($request), Json::ip($request))]);
    }

    /** @return array<string, mixed> */
    private function user(int $id, StaffSession $staff): array
    {
        foreach ($this->services->team()->users($staff)['users'] as $user) {
            if ($user['id'] === $id) {
                return $user;
            }
        }

        return ['id' => $id];
    }

    private function staff(ServerRequestInterface $request): StaffSession
    {
        $staff = $request->getAttribute('staff');
        \assert($staff instanceof StaffSession);

        return $staff;
    }
}
