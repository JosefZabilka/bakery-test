<?php

declare(strict_types=1);

namespace Bakery;

use Bakery\Audit\AuditLog;
use Bakery\Auth\LoginThrottle;
use Bakery\Auth\SessionStore;
use Bakery\Auth\StaffAuthService;
use Bakery\Http\Cookies;
use Bakery\Mail\Mailer;
use Bakery\Mail\MailWorker;
use Bakery\Mail\Outbox;
use Bakery\Mail\PhpMailerTransport;
use Bakery\Support\Clock;
use Bakery\Support\Config;
use Bakery\Support\Database;
use Bakery\Support\Settings;

/** Tiny lazy service container: one place that wires the app (tests swap clock, PDO, mailer). */
final class Services
{
    private ?\PDO $pdo;
    private ?Settings $settings = null;
    private ?SessionStore $sessions = null;

    public function __construct(
        public readonly Config $config,
        ?\PDO $pdo = null,
        public readonly Clock $clock = new Clock(),
        private ?Mailer $mailer = null,
    ) {
        $this->pdo = $pdo;
    }

    public function pdo(): \PDO
    {
        return $this->pdo ??= Database::connect($this->config);
    }

    public function settings(): Settings
    {
        return $this->settings ??= new Settings($this->pdo());
    }

    public function cookies(): Cookies
    {
        return new Cookies($this->config->bool('COOKIE_SECURE'));
    }

    public function sessions(): SessionStore
    {
        return $this->sessions ??= new SessionStore($this->pdo(), $this->clock);
    }

    public function audit(): AuditLog
    {
        return new AuditLog($this->pdo(), $this->clock);
    }

    public function outbox(): Outbox
    {
        return new Outbox($this->pdo(), $this->clock);
    }

    public function staffAuth(): StaffAuthService
    {
        return new StaffAuthService(
            $this->pdo(),
            $this->clock,
            new LoginThrottle($this->pdo(), $this->clock, 'staff'),
            $this->sessions(),
            $this->audit(),
            $this->outbox(),
            $this->settings(),
            $this->config->get('ADMIN_URL', 'http://localhost:5181/admin'),
        );
    }

    public function mailer(): Mailer
    {
        return $this->mailer ??= new PhpMailerTransport($this->config);
    }

    public function mailWorker(): MailWorker
    {
        return new MailWorker($this->pdo(), $this->mailer(), $this->clock);
    }
}
