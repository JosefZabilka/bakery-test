<?php

declare(strict_types=1);

namespace Bakery;

use Bakery\Account\AccountService;
use Bakery\Account\CustomerAuthEmails;
use Bakery\Account\CustomerAuthService;
use Bakery\Account\CustomerSessionStore;
use Bakery\Audit\AuditLog;
use Bakery\Auth\LoginThrottle;
use Bakery\Auth\SessionStore;
use Bakery\Auth\StaffAuthService;
use Bakery\Catalog\CatalogService;
use Bakery\Catalog\Media;
use Bakery\Catalog\PhotoProcessor;
use Bakery\Catalog\ProductService;
use Bakery\Catalog\Stock;
use Bakery\Http\Cookies;
use Bakery\Mail\Mailer;
use Bakery\Mail\MailWorker;
use Bakery\Mail\Outbox;
use Bakery\Mail\PhpMailerTransport;
use Bakery\Pickup\PickupCalendar;
use Bakery\Pickup\PickupSettingsService;
use Bakery\Pickup\ShopService;
use Bakery\Production\ProductionService;
use Bakery\Reservations\Customers;
use Bakery\Reservations\OrderLinks;
use Bakery\Reservations\ReservationCancelService;
use Bakery\Reservations\ReservationEmails;
use Bakery\Reservations\ReservationRepository;
use Bakery\Reservations\ReservationService;
use Bakery\Reservations\ReservationStatusService;
use Bakery\Reservations\StockGuard;
use Bakery\Support\Clock;
use Bakery\Support\Config;
use Bakery\Support\Database;
use Bakery\Support\Idempotency;
use Bakery\Support\RateLimiter;
use Bakery\Support\Settings;

/** Tiny lazy service container: one place that wires the app (tests swap clock, PDO, mailer). */
final class Services
{
    private ?\PDO $pdo;
    private ?Settings $settings = null;
    private ?SessionStore $sessions = null;
    private ?CustomerSessionStore $customerSessions = null;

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

    public function customerSessions(): CustomerSessionStore
    {
        return $this->customerSessions ??= new CustomerSessionStore($this->pdo(), $this->clock);
    }

    public function customerAuth(): CustomerAuthService
    {
        return new CustomerAuthService(
            $this->pdo(),
            $this->clock,
            new LoginThrottle($this->pdo(), $this->clock, 'customer', LoginThrottle::CUSTOMER_LOCK_SECONDS),
            $this->customerSessions(),
            $this->customers(),
            new CustomerAuthEmails($this->outbox(), $this->settings(), $this->config->get('WEB_URL', 'http://localhost:5180')),
            $this->audit(),
            new RateLimiter($this->pdo(), $this->clock),
        );
    }

    public function account(): AccountService
    {
        return new AccountService(
            $this->pdo(),
            $this->clock,
            $this->calendar(),
            $this->reservationRepository(),
            $this->reservations(),
            $this->products(),
            $this->shop(),
            $this->audit(),
            $this->media(),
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

    public function calendar(): PickupCalendar
    {
        return new PickupCalendar($this->pdo(), $this->clock, $this->settings());
    }

    public function stock(): Stock
    {
        return new Stock($this->pdo());
    }

    public function stockGuard(): StockGuard
    {
        return new StockGuard($this->pdo(), $this->stock(), $this->calendar());
    }

    public function orderLinks(): OrderLinks
    {
        return new OrderLinks($this->config, $this->config->get('WEB_URL', 'http://localhost:5180'));
    }

    public function reservationRepository(): ReservationRepository
    {
        return new ReservationRepository($this->pdo());
    }

    public function reservationEmails(): ReservationEmails
    {
        return new ReservationEmails(
            $this->outbox(),
            $this->settings(),
            $this->orderLinks(),
            $this->clock,
            $this->config->get('WEB_URL', 'http://localhost:5180'),
            $this->config->int('E08_DELAY_MINUTES', ReservationStatusService::UNDO_MINUTES),
        );
    }

    public function reservations(): ReservationService
    {
        return new ReservationService(
            $this->pdo(),
            $this->clock,
            $this->calendar(),
            $this->stockGuard(),
            $this->reservationRepository(),
            new Customers($this->pdo()),
            $this->reservationEmails(),
            $this->audit(),
            new Idempotency($this->pdo(), $this->clock),
            $this->orderLinks(),
        );
    }

    public function reservationCancel(): ReservationCancelService
    {
        return new ReservationCancelService(
            $this->pdo(),
            $this->clock,
            $this->calendar(),
            $this->reservationRepository(),
            $this->reservationEmails(),
            $this->audit(),
            $this->orderLinks(),
            new RateLimiter($this->pdo(), $this->clock),
        );
    }

    public function reservationStatus(): ReservationStatusService
    {
        return new ReservationStatusService(
            $this->pdo(),
            $this->clock,
            $this->calendar(),
            $this->stockGuard(),
            $this->reservationRepository(),
            $this->reservationEmails(),
            $this->audit(),
        );
    }

    public function customers(): Customers
    {
        return new Customers($this->pdo());
    }

    public function media(): Media
    {
        $dir = $this->config->get('MEDIA_DIR', '') ?: dirname(__DIR__) . '/public/media';

        return new Media($dir, $this->config->get('MEDIA_URL', '') ?: '/media');
    }

    public function products(): ProductService
    {
        $media = $this->media();

        return new ProductService($this->pdo(), $this->clock, $this->calendar(), $this->stock(), $media, new PhotoProcessor($media), $this->audit());
    }

    public function catalog(): CatalogService
    {
        $media = $this->media();

        return new CatalogService($this->pdo(), $this->clock, $this->settings(), $this->calendar(), $this->stock(), $this->products(), $this->shop(), $media, new PhotoProcessor($media), $this->audit());
    }

    public function pickupSettings(): PickupSettingsService
    {
        return new PickupSettingsService($this->pdo(), $this->clock, $this->settings(), $this->calendar(), $this->audit());
    }

    public function shop(): ShopService
    {
        return new ShopService($this->pdo(), $this->clock, $this->settings(), $this->calendar(), $this->stock(), $this->stockGuard());
    }

    public function production(): ProductionService
    {
        return new ProductionService($this->pdo(), $this->clock, $this->audit());
    }
}
