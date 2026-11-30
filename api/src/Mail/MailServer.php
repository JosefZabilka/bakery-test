<?php

declare(strict_types=1);

namespace Bakery\Mail;

use Bakery\Settings\SecretBox;
use Bakery\Support\Config;
use Bakery\Support\Settings;

/**
 * Where e-mails go out:
 *  1. .env MAIL_* while MAIL_HOST is set there (dev Mailpit, tests, hosts that prefer .env);
 *  2. «E-maily › Odesílání» SMTP (settings smtp_*, password decrypted with APP_KEY) when
 *     mail_transport is "smtp" and a server is filled in;
 *  3. otherwise the hosting's mail() (or sendmail when mail() is disabled), see LocalMail.
 * Read fresh on every call, so the long-running mail worker picks up admin changes.
 *
 * transport: smtp | mail | sendmail | none (none = nothing can send, mails wait in the outbox).
 *
 * @phpstan-type Server array{source: string, transport: string, host: string, port: int, user: string, pass: string, encryption: string, from: string, fromName: string}
 */
final class MailServer
{
    private const LOCAL_CATCHERS = ['127.0.0.1', 'localhost', '::1', 'mailpit'];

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
        if ($this->envHost() !== '') {
            return [
                'source' => 'env',
                'transport' => 'smtp',
                'host' => $this->envHost(),
                'port' => $this->config->int('MAIL_PORT', 1025),
                'user' => $this->config->get('MAIL_USER', ''),
                'pass' => $this->config->get('MAIL_PASS', ''),
                'encryption' => $this->config->get('MAIL_ENCRYPTION', ''),
                'from' => $this->config->get('MAIL_FROM', '') ?: $from,
                'fromName' => $this->config->get('MAIL_FROM_NAME', '') ?: $fromName,
            ];
        }
        if (self::usesSmtp($s)) {
            $stored = $s->get('smtp_password');

            return [
                'source' => 'settings',
                'transport' => 'smtp',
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

        return [
            'source' => 'settings',
            'transport' => LocalMail::method($this->config) ?? 'none',
            'host' => '',
            'port' => 0,
            'user' => '',
            'pass' => '',
            'encryption' => '',
            'from' => $from,
            'fromName' => $fromName,
        ];
    }

    /**
     * How e-mails leave, for the admin: "smtp" (a real server), "mail" (the hosting's mail()
     * or sendmail), "simulation" (a local catcher such as Mailpit: nothing reaches customers)
     * or "off" (nothing can send: no SMTP and mail() is unavailable; mails wait in the outbox).
     * Doesn't decrypt the SMTP password.
     */
    public function mode(): string
    {
        $host = $this->envHost();
        if ($host === '') {
            $s = ($this->settings)();
            if (!self::usesSmtp($s)) {
                return LocalMail::method($this->config) === null ? 'off' : 'mail';
            }
            $host = $s->get('smtp_host');
        }
        if (in_array(strtolower($host), self::LOCAL_CATCHERS, true) || $this->config->bool('MAIL_SIMULATION')) {
            return 'simulation';
        }

        return 'smtp';
    }

    /** SMTP from the settings: chosen («SMTP») and a server filled in; else the hosting's mail(). */
    private static function usesSmtp(Settings $s): bool
    {
        return $s->get('mail_transport', 'smtp') !== 'mail' && trim($s->get('smtp_host')) !== '';
    }

    private function envHost(): string
    {
        return trim($this->config->get('MAIL_HOST', ''));
    }
}
