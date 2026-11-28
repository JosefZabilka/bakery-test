<?php

declare(strict_types=1);

namespace Bakery\Http\Action;

use Bakery\Auth\StaffSession;
use Bakery\Http\ApiError;
use Bakery\Http\Json;
use Bakery\Services;
use Bakery\Settings\SettingsValidator;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;

/** Admin «Nastavení»: settings groups, site keys, Propojení s webem status (docs/settings-api.md). */
final class SettingsActions
{
    public function __construct(private readonly Services $services) {}

    public function all(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, $this->services->settingsAdmin()->all($this->staff($request)));
    }

    /** @param array<string, string> $args */
    public function group(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        return Json::respond($response, $this->services->settingsAdmin()->group($args['group']));
    }

    /** @param array<string, string> $args */
    public function save(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        return Json::respond($response, $this->services->settingsAdmin()->save($args['group'], Json::body($request), $this->staff($request), Json::ip($request)));
    }

    public function siteKeys(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, ['keys' => $this->services->siteKeys()->list()]);
    }

    public function createSiteKey(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $created = $this->services->siteKeys()->create(Json::body($request), $this->staff($request), Json::ip($request));

        return Json::respond($response->withHeader('Cache-Control', 'no-store'), $created, 201);
    }

    /** @param array<string, string> $args */
    public function revokeSiteKey(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        return Json::respond($response, ['key' => $this->services->siteKeys()->revoke((int) $args['id'], $this->staff($request), Json::ip($request))]);
    }

    public function connection(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, ['status' => $this->services->webTraffic()->status()]);
    }

    public function checkConnection(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $url = Json::string(Json::body($request), 'url', 255);
        $origin = SettingsValidator::originOf($url);
        if ($origin === null || SettingsValidator::origin($origin) === null) {
            throw ApiError::validation(['url' => 'Zadejte adresu stránky s objednávkou, např. https://www.vaseweb.cz/objednavky.']);
        }

        return Json::respond($response, ['check' => $this->services->webTraffic()->check($origin)]);
    }

    private function staff(ServerRequestInterface $request): StaffSession
    {
        $staff = $request->getAttribute('staff');
        \assert($staff instanceof StaffSession);

        return $staff;
    }
}
