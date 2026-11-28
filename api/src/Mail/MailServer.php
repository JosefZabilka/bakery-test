<?php

declare(strict_types=1);

namespace Bakery\Mail;

use Bakery\Settings\SecretBox;
use Bakery\Support\Config;
use Bakery\Support\Settings;

/**
 * Where e-mails go out: .env MAIL_* while MAIL_HOST is set there (dev Mailpit, tests, hosts that
 * prefer .env), otherwise «E-maily › Odesílání» (settings smtp_*, password decrypted with APP_KEY).
 * Read fresh on every call, so the long-running mail worker picks up admin changes.
 *
 * @phpstan-type Server array{source: string, host: string, port: int, user: string, pass: string, encryption: string, from: string, fromName: string}
 */
final class MailServer
{
    /** @param \Closure(): Settings $settings a fresh (uncached) instance per call */
    public function __construct(
        private readonly Config $config,
        private readonly \Closure $settings,
        private readonly SecretBox $secrets,
    ) {}

    /** @return Server */
    public function resolve(): array
    {
        $s = ($this->settings)();
        $from = $s->get('mail_from_email', $s->get('sender_email', $s->get('contact_email')));
        $fromName = $s->get('mail_from_name', $s->get('sender_name', $s->get('shop_name')));
        if (trim($this->config->get('MAIL_HOST', '')) !== '') {
            return [
                'source' => 'env',
                'host' => trim($this->config->get('MAIL_HOST')),
                'port' => $this->config->int('MAIL_PORT', 1025),
                'user' => $this->config->get('MAIL_USER', ''),
                'pass' => $this->config->get('MAIL_PASS', ''),
                'encryption' => $this->config->get('MAIL_ENCRYPTION', ''),
                'from' => $this->config->get('MAIL_FROM', '') ?: $from,
                'fromName' => $this->config->get('MAIL_FROM_NAME', '') ?: $fromName,
            ];
        }
        $stored = $s->get('smtp_password');

        return [
            'source' => 'settings',
            'host' => $s->get('smtp_host'),
            'port' => $s->int('smtp_port', 587),
            'user' => $s->get('smtp_user'),
            'pass' => $stored === '' ? '' : ($this->secrets->decrypt($stored) ?? ''),
            'encryption' => match ($s->get('smtp_encryption')) {
                'ssl' => 'ssl',
                'none' => '',
                default => 'tls',
            },
            'from' => $from,
            'fromName' => $fromName,
        ];
    }
}
