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
use Psr\Http\Message\UploadedFileInterface;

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
     * returns the raw SMTP / mail() error for the code box. The admin saves the form first.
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
            throw new ApiError(409, 'sending_not_set_up', 'Odesílání ještě není nastavené. Hosting nemá funkci mail(): vyplňte server SMTP a uložte.');
        }
        $shop = $this->services->settings()->get('shop_name');
        $text = "Dobrý den,\n\ntento e-mail poslala administrace ({$shop}), aby ověřila nastavení odesílání. Když ho čtete, odesílání funguje.";
        $html = '<p>' . nl2br(htmlspecialchars($text, ENT_QUOTES)) . '</p>';
        try {
            $this->services->mailer()->send(new EmailMessage('test', $to, null, 'Zkušební e-mail z administrace', $html, $text));
        } catch (\Throwable $e) {
            error_log(sprintf('[settings] test e-mail (%s) to %s failed: %s', $mode, $to, $e->getMessage()));
            $this->services->audit()->record($staff->userId, 'settings.test_email', 'settings', 'email', null, ['to' => $to, 'mode' => $mode, 'ok' => false], Json::ip($request));
            [$code, $message] = $mode === 'mail'
                ? ['mail_failed', 'Zkušební e-mail se nepodařilo odeslat funkcí mail(). Hosting ji možná nepovoluje nebo odmítl adresu odesílatele. Zkuste server SMTP.']
                : ['smtp_failed', 'Zkušební e-mail se nepodařilo odeslat. Zkontrolujte server, port, přihlášení a zabezpečení.'];
            throw new ApiError(502, $code, $message, [], ['detail' => mb_substr($e->getMessage(), 0, 500)]);
        }
        $this->services->audit()->record($staff->userId, 'settings.test_email', 'settings', 'email', null, ['to' => $to, 'mode' => $mode, 'ok' => true], Json::ip($request));

        return Json::respond($response, ['sent' => true, 'to' => $to, 'mode' => $mode]);
    }

    /**
     * «Vzhled»: multipart `file` → logo (SVG/PNG ≤ 2 MB) or storefront photo (JPG/PNG ≤ 10 MB).
     *
     * @param array<string, string> $args
     */
    public function uploadMedia(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        /** @var 'logo'|'storefront_photo' $key */
        $key = $args['key'];
        $file = $request->getUploadedFiles()['file'] ?? null;
        if (!$file instanceof UploadedFileInterface || $file->getError() !== UPLOAD_ERR_OK) {
            $tooBig = $file instanceof UploadedFileInterface && in_array($file->getError(), [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true);
            throw ApiError::validation([$key => $tooBig ? ($key === 'logo' ? 'Logo může mít nejvýš 2 MB.' : 'Fotka může mít nejvýš 10 MB.') : 'Vyberte soubor k nahrání.']);
        }
        $tmp = (string) tempnam(sys_get_temp_dir(), 'brand');
        try {
            $file->moveTo($tmp);
            $result = $this->services->settingsAdmin()->saveMedia($key, $tmp, (int) $file->getSize(), $this->staff($request), Json::ip($request));
        } finally {
            if (is_file($tmp)) {
                unlink($tmp);
            }
        }

        return Json::respond($response, $result);
    }

    /** @param array<string, string> $args */
    public function removeMedia(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        /** @var 'logo'|'storefront_photo' $key */
        $key = $args['key'];

        return Json::respond($response, $this->services->settingsAdmin()->saveMedia($key, null, 0, $this->staff($request), Json::ip($request)));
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
        return Json::respond($response, ['status' => $this->services->webTraffic()->status(), 'installation' => $this->installation()]);
    }

    /**
     * Addresses of this installation for «Napojení na web» (T-1193): the system (API, admin) from
     * ADMIN_URL that the installer writes as <system>/admin, the customer website from settings
     * web_url (else WEB_URL). null = not known, the guide shows no snippets then.
     *
     * @return array{systemUrl: string|null, apiUrl: string|null, adminUrl: string|null, webUrl: string|null}
     */
    private function installation(): array
    {
        $origin = static function (string $url): ?string {
            $url = rtrim(trim($url), '/');

            return preg_match('~^https?://[^/\s?#]+(/[^\s?#]*)?$~', $url) === 1 ? $url : null;
        };
        $admin = $origin($this->services->config->get('ADMIN_URL', ''));
        $system = $admin === null ? null : (preg_replace('~/admin$~', '', $admin) ?? $admin);
        $web = $origin($this->services->settings()->get('web_url')) ?? $origin($this->services->config->get('WEB_URL', ''));

        return [
            'systemUrl' => $system,
            'apiUrl' => $system === null ? null : $system . '/api/v1',
            'adminUrl' => $admin,
            'webUrl' => $web,
        ];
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
