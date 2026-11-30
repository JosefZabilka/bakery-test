<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\AppFactory;
use Bakery\Services;
use Bakery\Support\Config;
use Bakery\Support\Database;

/** Admin «Nastavení» API: groups, validation, secrets, permissions, public brand (goal #32). */
final class SettingsApiTest extends AdminPhase4TestCase
{
    protected const APP_KEY = 'base64:MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=';

    protected function config(): Config
    {
        return parent::config()->with(['APP_KEY' => self::APP_KEY]);
    }

    public function testOwnerReadsEveryGroupWithDefaultsAndMaskedSecrets(): void
    {
        $this->loginOwner();
        $groups = $this->getJson('/api/v1/admin/settings')['groups'];

        self::assertSame(['bakery', 'appearance', 'email', 'web'], array_keys($groups));
        self::assertSame('Pekárna U Lípy', $groups['bakery']['values']['shop_name']);
        self::assertSame('Lipová 12', $groups['bakery']['values']['address_street'], 'phase 0 key `address` until saved');
        self::assertSame('Platíte až při vyzvednutí.', $groups['bakery']['values']['payment_note'], 'registry default');
        self::assertSame('#8C4A22', $groups['appearance']['values']['brand_accent']);
        self::assertNull($groups['appearance']['values']['logo']);
        self::assertSame(['set' => false, 'readable' => true], $groups['email']['values']['smtp_password']);
        self::assertSame(587, $groups['email']['values']['smtp_port']);
        self::assertSame([], $groups['web']['values']['allowed_origins']);
        self::assertSame('shipped', $groups['web']['values']['web_mode']);
        self::assertSame($groups['bakery'], $this->getJson('/api/v1/admin/settings/bakery'));
    }

    public function testSaveNormalisesValidatesAndAuditsOnlyChanges(): void
    {
        $this->loginOwner();
        $saved = $this->send('PUT', '/api/v1/admin/settings/bakery', ['values' => [
            'shop_name' => '  Pekárna U Lípy  ',
            'phone' => '601234567',
            'address_zip' => '61600',
            'address_city' => 'Brno-Žabovřesky',
            'legal_ico' => '255 96 641',
            'legal_dic' => 'cz25596641',
            'contact_email' => 'objednavky@pekarnaulipy.cz',
            'cancel_terms_text' => "První řádek.\r\nDruhý řádek.",
        ]], 200);
        $v = $saved['values'];
        self::assertSame('+420 601 234 567', $v['phone']);
        self::assertSame('616 00', $v['address_zip']);
        self::assertSame('25596641', $v['legal_ico']);
        self::assertSame('CZ25596641', $v['legal_dic']);
        self::assertSame("První řádek.\nDruhý řádek.", $v['cancel_terms_text']);
        self::assertSame('2026-11-27T10:00:00+00:00', $saved['savedAt']);

        $audit = Database::all($this->pdo, "SELECT entity_id, before_json, after_json FROM audit_log WHERE action = 'settings.save'")[0];
        self::assertSame('bakery', $audit['entity_id']);
        $after = json_decode((string) $audit['after_json'], true);
        self::assertArrayNotHasKey('shop_name', $after, 'unchanged after trimming');
        self::assertArrayNotHasKey('phone', $after, 'same value as before');
        self::assertSame('616 00', $after['address_zip']);
        self::assertSame('1', Database::run($this->pdo, "SELECT `value` FROM settings WHERE `key` = 'settings_version'")->fetchColumn());

        $errors = $this->send('PUT', '/api/v1/admin/settings/bakery', ['values' => [
            'shop_name' => '',
            'contact_email' => 'neni-email',
            'legal_ico' => '25596642',
            'address_zip' => '616',
            'phone' => '12345',
            'about_short' => str_repeat('a', 201),
            'brand_accent' => '#000000',
            'unknown_key' => 'x',
        ]], 422)['error']['fields'];
        self::assertSame(['shop_name', 'contact_email', 'legal_ico', 'address_zip', 'phone', 'about_short', 'brand_accent', 'unknown_key'], array_keys($errors));
        self::assertStringContainsString('kontrolní součet', $errors['legal_ico']);
        self::assertSame('Neznámé nastavení.', $errors['brand_accent'], 'a key of another group');
        self::assertSame('Pekárna U Lípy', $this->getJson('/api/v1/admin/settings/bakery')['values']['shop_name'], 'nothing saved');

        self::assertArrayHasKey('logo', $this->send('PUT', '/api/v1/admin/settings/appearance', ['values' => ['logo' => 'x.svg']], 422)['error']['fields']);
        $this->send('PUT', '/api/v1/admin/settings/bakery', ['values' => []], 422);
        $this->send('PUT', '/api/v1/admin/settings/bakery', ['values' => ['a']], 422);
        self::assertSame(404, $this->request('PUT', '/api/v1/admin/settings/neco', ['values' => ['a' => 'b']])->getStatusCode());
    }

    public function testBrandColourNeedsReadableWhiteText(): void
    {
        $this->loginOwner();
        $error = $this->send('PUT', '/api/v1/admin/settings/appearance', ['values' => ['brand_accent' => '#F5C542']], 422)['error']['fields']['brand_accent'];
        self::assertStringContainsString('1,6 : 1', $error);
        $this->send('PUT', '/api/v1/admin/settings/appearance', ['values' => ['brand_accent' => 'zelená']], 422);

        $saved = $this->send('PUT', '/api/v1/admin/settings/appearance', ['values' => ['brand_accent' => '#1f6f43', 'storefront_alt' => 'Výloha']], 200);
        self::assertSame('#1F6F43', $saved['values']['brand_accent']);
        self::assertSame('#1F6F43', $this->getJson('/api/v1/public/settings')['brand']['accent']);
    }

    public function testSmtpPasswordIsEncryptedAndWriteOnly(): void
    {
        $this->loginOwner();
        self::assertArrayHasKey('mail_from_email', $this->send('PUT', '/api/v1/admin/settings/email', ['values' => ['smtp_host' => 'smtp.seznam.cz']], 422)['error']['fields']);

        $saved = $this->send('PUT', '/api/v1/admin/settings/email', ['values' => [
            'smtp_host' => 'SMTP.Seznam.cz', 'smtp_port' => '465', 'smtp_encryption' => 'ssl', 'smtp_user' => 'objednavky@pekarna.cz',
            'smtp_password' => ' tajné heslo ', 'mail_from_email' => 'objednavky@pekarna.cz', 'mail_from_name' => 'Pekárna',
        ]], 200)['values'];
        self::assertSame('smtp.seznam.cz', $saved['smtp_host']);
        self::assertSame(465, $saved['smtp_port']);
        self::assertSame(['set' => true, 'readable' => true], $saved['smtp_password']);
        $stored = (string) Database::run($this->pdo, "SELECT `value` FROM settings WHERE `key` = 'smtp_password'")->fetchColumn();
        self::assertStringStartsWith('v1:', $stored);
        self::assertStringNotContainsString('tajné', $stored);
        self::assertStringNotContainsString('tajné', (string) Database::run($this->pdo, 'SELECT GROUP_CONCAT(after_json) FROM audit_log')->fetchColumn());
        self::assertSame(' tajné heslo ', $this->services->settingsAdmin()->secret('smtp_password'), 'stored exactly, spaces too');

        // Empty = unchanged; null = removed.
        $this->send('PUT', '/api/v1/admin/settings/email', ['values' => ['smtp_password' => '', 'smtp_port' => 587]], 200);
        self::assertSame($stored, Database::run($this->pdo, "SELECT `value` FROM settings WHERE `key` = 'smtp_password'")->fetchColumn());
        self::assertFalse($this->send('PUT', '/api/v1/admin/settings/email', ['values' => ['smtp_password' => null]], 200)['values']['smtp_password']['set']);
        foreach (['smtp_port' => 0, 'smtp_encryption' => 'tls', 'smtp_host' => 'smtp seznam', 'smtp_password' => "a\nb"] as $key => $bad) {
            self::assertArrayHasKey($key, $this->send('PUT', '/api/v1/admin/settings/email', ['values' => [$key => $bad]], 422)['error']['fields'], $key);
        }
    }

    public function testSecretNeedsAppKey(): void
    {
        $this->services = new Services(parent::config()->with(['APP_KEY' => '']), $this->pdo, $this->clock, $this->mailer);
        $this->app = AppFactory::create($this->services);
        $this->loginOwner();

        $error = $this->send('PUT', '/api/v1/admin/settings/email', ['values' => ['smtp_password' => 'heslo']], 409)['error'];
        self::assertSame('app_key_missing', $error['code']);
        self::assertSame(0, $this->countRows("SELECT COUNT(*) FROM settings WHERE `key` = 'smtp_password'"));
    }

    public function testWebGroupOriginsAndMode(): void
    {
        $this->loginOwner();
        $saved = $this->send('PUT', '/api/v1/admin/settings/web', ['values' => [
            'web_mode' => 'other_domain', 'web_url' => 'https://www.Partner.cz/', 'order_page_mode' => 'hosted',
            'allowed_origins' => ['https://WWW.partner.cz/', 'https://shop.partner.cz:8443', 'http://localhost:5180'],
        ]], 200)['values'];
        self::assertSame(['https://www.partner.cz', 'https://shop.partner.cz:8443', 'http://localhost:5180'], $saved['allowed_origins']);
        self::assertSame('https://www.partner.cz', $saved['web_url']);

        foreach ([['https://x.cz/objednavky'], ['http://x.cz'], ['https://x.cz', 'https://X.cz'], 'https://x.cz', [5], array_fill(0, 21, 'https://x.cz')] as $bad) {
            self::assertArrayHasKey('allowed_origins', $this->send('PUT', '/api/v1/admin/settings/web', ['values' => ['allowed_origins' => $bad]], 422)['error']['fields']);
        }
        self::assertArrayHasKey('web_url', $this->send('PUT', '/api/v1/admin/settings/web', ['values' => ['web_url' => '']], 422)['error']['fields'], 'own website needs its address');
        self::assertArrayHasKey('web_url', $this->send('PUT', '/api/v1/admin/settings/web', ['values' => ['web_url' => 'https://x.cz/?a=1']], 422)['error']['fields']);
        self::assertArrayHasKey('web_mode', $this->send('PUT', '/api/v1/admin/settings/web', ['values' => ['web_mode' => 'iframe']], 422)['error']['fields']);
    }

    public function testPermissionsPerGroup(): void
    {
        $this->loginAs('vedouci');
        self::assertSame(['email'], array_keys($this->getJson('/api/v1/admin/settings')['groups']));
        $this->getJson('/api/v1/admin/settings/email');
        foreach (['bakery', 'appearance', 'web'] as $group) {
            self::assertSame(403, $this->request('GET', "/api/v1/admin/settings/{$group}")->getStatusCode());
            self::assertSame(403, $this->request('PUT', "/api/v1/admin/settings/{$group}", ['values' => ['shop_name' => 'X']])->getStatusCode());
        }
        self::assertSame(403, $this->request('GET', '/api/v1/admin/site-keys')->getStatusCode());

        $this->loginAs('prodavac');
        self::assertSame(403, $this->request('GET', '/api/v1/admin/settings')->getStatusCode());
        self::assertSame(403, $this->request('PUT', '/api/v1/admin/settings/email', ['values' => ['smtp_host' => 'x.cz']])->getStatusCode());

        $this->newBrowser();
        self::assertSame(401, $this->request('GET', '/api/v1/admin/settings')->getStatusCode());
    }

    public function testPublicSettingsCarryTheBrandButNoPrivateKeys(): void
    {
        $this->loginOwner();
        $this->send('PUT', '/api/v1/admin/settings/bakery', ['values' => ['about_short' => 'Kváskový chléb.', 'address_city' => 'Brno', 'address_zip' => '616 00', 'legal_operator' => 'Lípa s.r.o.']], 200);
        $this->send('PUT', '/api/v1/admin/settings/email', ['values' => ['smtp_host' => 'smtp.x.cz', 'smtp_password' => 'heslo', 'mail_from_email' => 'a@x.cz']], 200);
        $this->send('PUT', '/api/v1/admin/settings/web', ['values' => ['allowed_origins' => ['https://www.partner.cz']]], 200);

        $this->newBrowser();
        $response = $this->request('GET', '/api/v1/public/settings');
        $data = $this->json($response);
        self::assertSame('Pekárna U Lípy', $data['shop']['shopName'], 'phase 1 block unchanged');
        self::assertSame('Lipová 12', $data['shop']['address']);
        $brand = $data['brand'];
        self::assertSame('Pekárna U Lípy', $brand['name']);
        self::assertSame(['street' => 'Lipová 12', 'city' => 'Brno', 'zip' => '616 00'], $brand['address']);
        self::assertSame('Kváskový chléb.', $brand['aboutShort']);
        self::assertSame('Lípa s.r.o.', $brand['legal']['operator']);
        self::assertSame(3, $brand['version']);
        $body = (string) $response->getBody();
        foreach (['smtp', 'heslo', 'partner.cz', 'mail_from', 'allowed'] as $private) {
            self::assertStringNotContainsString($private, $body);
        }
    }

    public function testShopAddressFollowsTheRegistryKey(): void
    {
        $this->loginOwner();
        $this->send('PUT', '/api/v1/admin/settings/bakery', ['values' => ['address_street' => 'Nová 5']], 200);
        self::assertSame('Nová 5', $this->services->settings()->shop()['address'], 'e-mails, ICS and the web footer read it');
    }

    public function testTestEmailSendsNowAndShowsTheRawError(): void
    {
        $this->loginOwner();
        $sent = $this->send('POST', '/api/v1/admin/settings/email/test', [], 200);
        self::assertSame(['sent' => true, 'to' => self::OWNER_EMAIL, 'mode' => 'simulation'], $sent);
        self::assertSame('Zkušební e-mail z administrace', $this->mailer->sent[0]->subject);
        self::assertStringContainsString('Pekárna U Lípy', $this->mailer->sent[0]->text);
        self::assertSame(0, $this->countRows('SELECT COUNT(*) FROM email_outbox'), 'not queued');

        $this->mailer->failuresLeft = 1;
        $error = $this->send('POST', '/api/v1/admin/settings/email/test', ['to' => 'jana@example.cz'], 502)['error'];
        self::assertSame('smtp_failed', $error['code']);
        self::assertSame('SMTP connect() failed', $error['detail']);
        self::assertSame(2, $this->countRows("SELECT COUNT(*) FROM audit_log WHERE action = 'settings.test_email'"));
        self::assertArrayHasKey('to', $this->send('POST', '/api/v1/admin/settings/email/test', ['to' => 'neni'], 422)['error']['fields']);
    }

    public function testWithoutEnvHostTheSettingsDecideSending(): void
    {
        $this->services = new Services($this->config()->with(['MAIL_HOST' => '', 'MAIL_FROM' => '', 'MAIL_FROM_NAME' => '', 'MAIL_LOCAL_METHOD' => 'off']), $this->pdo, $this->clock, $this->mailer);
        $this->app = AppFactory::create($this->services);
        $this->loginOwner();
        self::assertSame(['mode' => 'off', 'connected' => false], $this->getJson('/api/v1/admin/email-templates')['sending'], 'no SMTP and no mail() on this host');
        self::assertSame('sending_not_set_up', $this->send('POST', '/api/v1/admin/settings/email/test', [], 409)['error']['code']);

        $this->send('PUT', '/api/v1/admin/settings/email', ['values' => [
            'smtp_host' => 'smtp.seznam.cz', 'smtp_port' => 465, 'smtp_encryption' => 'ssl', 'smtp_user' => 'u@pekarna.cz',
            'smtp_password' => 'heslo-123', 'mail_from_email' => 'objednavky@pekarna.cz',
        ]], 200);
        self::assertSame('smtp', $this->getJson('/api/v1/admin/email-templates')['sending']['mode']);
        self::assertSame([
            'source' => 'settings', 'transport' => 'smtp', 'host' => 'smtp.seznam.cz', 'port' => 465, 'user' => 'u@pekarna.cz', 'pass' => 'heslo-123',
            'encryption' => 'ssl', 'from' => 'objednavky@pekarna.cz', 'fromName' => 'Pekárna U Lípy',
        ], $this->services->mailServer()->resolve(), 'from name falls back to the shop name');

        // .env MAIL_HOST (dev Mailpit) still wins; without MAIL_FROM the sender comes from the settings.
        $env = new Services($this->config()->with(['MAIL_FROM' => '']), $this->pdo, $this->clock, $this->mailer);
        self::assertSame(['env', '127.0.0.1', 'objednavky@pekarna.cz'], array_values(array_intersect_key($env->mailServer()->resolve(), ['source' => 1, 'host' => 1, 'from' => 1])));
    }

    public function testWithoutSmtpTheHostingsMailSends(): void
    {
        $this->services = new Services($this->config()->with(['MAIL_HOST' => '', 'MAIL_FROM' => '', 'MAIL_LOCAL_METHOD' => 'mail']), $this->pdo, $this->clock, $this->mailer);
        $this->app = AppFactory::create($this->services);
        $this->loginOwner();
        self::assertSame('smtp', $this->getJson('/api/v1/admin/settings/email')['values']['mail_transport'], 'default: SMTP when it is set');
        self::assertSame(['mode' => 'mail', 'connected' => true], $this->getJson('/api/v1/admin/email-templates')['sending'], 'empty SMTP server: mail()');
        self::assertSame('mail', $this->services->mailServer()->resolve()['transport']);

        self::assertSame(['sent' => true, 'to' => self::OWNER_EMAIL, 'mode' => 'mail'], $this->send('POST', '/api/v1/admin/settings/email/test', [], 200));
        $this->mailer->failuresLeft = 1;
        $error = $this->send('POST', '/api/v1/admin/settings/email/test', [], 502)['error'];
        self::assertSame('mail_failed', $error['code'], 'the admin shows the reason instead of dropping it');
        self::assertSame('SMTP connect() failed', $error['detail']);

        // Choosing mail() needs a sender; choosing SMTP needs a server.
        self::assertArrayHasKey('mail_from_email', $this->send('PUT', '/api/v1/admin/settings/email', ['values' => ['mail_transport' => 'mail']], 422)['error']['fields']);
        self::assertArrayHasKey('smtp_host', $this->send('PUT', '/api/v1/admin/settings/email', ['values' => ['mail_transport' => 'smtp']], 422)['error']['fields']);
        self::assertArrayHasKey('mail_transport', $this->send('PUT', '/api/v1/admin/settings/email', ['values' => ['mail_transport' => 'sendmail']], 422)['error']['fields']);

        // A filled-in SMTP server wins; «Funkce mail() hostingu» keeps it stored but unused.
        $this->send('PUT', '/api/v1/admin/settings/email', ['values' => ['smtp_host' => 'smtp.seznam.cz', 'smtp_user' => 'u@pekarna.cz', 'mail_from_email' => 'objednavky@pekarna.cz']], 200);
        self::assertSame('smtp', $this->getJson('/api/v1/admin/email-templates')['sending']['mode']);
        self::assertSame('smtp', $this->services->mailServer()->resolve()['transport']);
        $saved = $this->send('PUT', '/api/v1/admin/settings/email', ['values' => ['mail_transport' => 'mail']], 200)['values'];
        self::assertSame(['mail', 'smtp.seznam.cz'], [$saved['mail_transport'], $saved['smtp_host']]);
        self::assertSame('mail', $this->getJson('/api/v1/admin/email-templates')['sending']['mode']);
        $server = $this->services->mailServer()->resolve();
        self::assertSame(['mail', '', 'objednavky@pekarna.cz'], [$server['transport'], $server['host'], $server['from']]);
        self::assertSame(['sent' => true, 'to' => self::OWNER_EMAIL, 'mode' => 'mail'], $this->send('POST', '/api/v1/admin/settings/email/test', [], 200));
    }
}
