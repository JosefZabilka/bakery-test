<?php

declare(strict_types=1);

namespace Bakery\Http\Action;

use Bakery\Auth\StaffSession;
use Bakery\Http\ApiError;
use Bakery\Http\Json;
use Bakery\Mail\EmailMessage;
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

    /**
     * «Odeslat zkušební e-mail» (NS10/NS11): sends right away, not through the outbox, and
     * returns the raw SMTP error for the code box. The admin saves the form first.
     */
    public function testEmail(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $staff = $this->staff($request);
        $body = Json::body($request);
        $to = Json::string($body, 'to', 190) ?: $staff->email;
        if (filter_var($to, FILTER_VALIDATE_EMAIL) === false) {
            throw ApiError::validation(['to' => 'Zadejte platný e-mail.']);
        }
        $mode = $this->services->emailTemplates()->sendingMode();
        if ($mode === 'off') {
            throw new ApiError(409, 'sending_not_set_up', 'Odesílání ještě není nastavené. Vyplňte server SMTP a uložte.');
        }
        $shop = $this->services->settings()->get('shop_name');
        $text = "Dobrý den,\n\ntento e-mail poslala administrace ({$shop}), aby ověřila nastavení odesílání. Když ho čtete, odesílání funguje.";
        $html = '<p>' . nl2br(htmlspecialchars($text, ENT_QUOTES)) . '</p>';
        try {
            $this->services->mailer()->send(new EmailMessage('test', $to, null, 'Zkušební e-mail z administrace', $html, $text));
        } catch (\Throwable $e) {
            $this->services->audit()->record($staff->userId, 'settings.test_email', 'settings', 'email', null, ['to' => $to, 'ok' => false], Json::ip($request));
            throw new ApiError(502, 'smtp_failed', 'Zkušební e-mail se nepodařilo odeslat. Zkontrolujte server, port, přihlášení a zabezpečení.', [], ['detail' => mb_substr($e->getMessage(), 0, 500)]);
        }
        $this->services->audit()->record($staff->userId, 'settings.test_email', 'settings', 'email', null, ['to' => $to, 'ok' => true], Json::ip($request));

        return Json::respond($response, ['sent' => true, 'to' => $to, 'mode' => $mode]);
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
