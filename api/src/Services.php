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
use Bakery\Catalog\CategoryService;
use Bakery\Catalog\Media;
use Bakery\Catalog\PhotoProcessor;
use Bakery\Catalog\ProductService;
use Bakery\Catalog\Stock;
use Bakery\Customers\CustomerAdminService;
use Bakery\Customers\CustomerGdpr;
use Bakery\Delivery\DeliveryRepository;
use Bakery\Delivery\DeliveryService;
use Bakery\Delivery\DeliverySettingsService;
use Bakery\Export\ExportJobs;
use Bakery\Export\ExportStorage;
use Bakery\Export\ExportWorker;
use Bakery\Export\GdprExportWriter;
use Bakery\Export\OrdersExportWriter;
use Bakery\Http\Cookies;
use Bakery\Mail\EmailLog;
use Bakery\Mail\EmailTemplates;
use Bakery\Mail\Mailer;
use Bakery\Mail\MailServer;
use Bakery\Mail\MailWorker;
use Bakery\Mail\Outbox;
use Bakery\Mail\PhpMailerTransport;
use Bakery\Pickup\PickupCalendar;
use Bakery\Pickup\PickupSettingsService;
use Bakery\Pickup\ShopService;
use Bakery\Production\OrderPartsService;
use Bakery\Production\OrderStatusSync;
use Bakery\Production\ProductionRepository;
use Bakery\Production\ProductionService;
use Bakery\Production\ProgressService;
use Bakery\Reservations\Customers;
use Bakery\Reservations\OrderLinks;
use Bakery\Reservations\ReservationCancelService;
use Bakery\Reservations\ReservationEmails;
use Bakery\Reservations\ReservationRepository;
use Bakery\Reservations\ReservationService;
use Bakery\Reservations\ReservationStatusService;
use Bakery\Reservations\StockGuard;
use Bakery\Settings\BrandMedia;
use Bakery\Settings\OriginPolicy;
use Bakery\Settings\SecretBox;
use Bakery\Settings\SettingsService;
use Bakery\Settings\SiteKeys;
use Bakery\Settings\WebTraffic;
use Bakery\Stats\StatsService;
use Bakery\StoreSales\StoreSaleService;
use Bakery\Support\Clock;
use Bakery\Support\Config;
use Bakery\Support\Database;
use Bakery\Support\Idempotency;
use Bakery\Support\RateLimiter;
use Bakery\Support\Settings;
use Bakery\Team\SystemStatus;
use Bakery\Team\TeamService;
use Bakery\Team\WorkshopService;
use Bakery\Workshop\WorkshopAuthService;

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

    public function settingsAdmin(): SettingsService
    {
        $media = $this->media();

        return new SettingsService($this->pdo(), $this->clock, $this->settings(), $this->secretBox(), $this->audit(), $media, new BrandMedia($media, new PhotoProcessor($media)));
    }

    public function mailServer(): MailServer
    {
        return new MailServer($this->config, fn(): Settings => new Settings($this->pdo()), $this->secretBox());
    }

    public function secretBox(): SecretBox
    {
        return new SecretBox($this->config->get('APP_KEY', ''));
    }

    public function siteKeys(): SiteKeys
    {
        return new SiteKeys($this->pdo(), $this->clock, $this->audit());
    }

    public function webTraffic(): WebTraffic
    {
        return new WebTraffic($this->pdo(), $this->clock, $this->settings());
    }

    /** Per request: reads the settings (lazily) once per instance. */
    public function originPolicy(): OriginPolicy
    {
        return new OriginPolicy($this->config, fn(): Settings => $this->settings());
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
        return $this->mailer ??= new PhpMailerTransport($this->mailServer());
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
            $this->config->int('E04_DELAY_MINUTES', ReservationEmails::READY_DELAY_MINUTES),
            $this->deliveryRepository(),
        );
    }

    public function deliveryRepository(): DeliveryRepository
    {
        return new DeliveryRepository($this->pdo());
    }

    public function delivery(): DeliveryService
    {
        return new DeliveryService(
            $this->pdo(),
            $this->clock,
            $this->settings(),
            $this->calendar(),
            $this->deliveryRepository(),
            $this->reservationRepository(),
            $this->reservationEmails(),
            $this->audit(),
        );
    }

    public function deliverySettings(): DeliverySettingsService
    {
        return new DeliverySettingsService($this->pdo(), $this->clock, $this->settings(), $this->calendar(), $this->deliveryRepository(), $this->audit());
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
            $this->delivery(),
            $this->deliveryRepository(),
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
        $dir = $this->config->path('MEDIA_DIR', dirname(__DIR__), dirname(__DIR__) . '/public/media');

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

    public function categories(): CategoryService
    {
        return new CategoryService($this->pdo(), $this->clock, $this->audit(), $this->catalog());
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
        return new ProductionService($this->pdo(), $this->clock, $this->audit(), $this->productionRepository(), $this->calendar()->rules());
    }

    public function storeSales(): StoreSaleService
    {
        return new StoreSaleService($this->pdo(), $this->clock, $this->calendar(), $this->stock(), $this->reservationRepository(), $this->audit(), new Idempotency($this->pdo(), $this->clock));
    }

    // Phase 5 -----------------------------------------------------------------

    public function productionRepository(): ProductionRepository
    {
        return new ProductionRepository($this->pdo());
    }

    public function orderStatusSync(): OrderStatusSync
    {
        return new OrderStatusSync($this->pdo(), $this->clock, $this->reservationRepository(), $this->reservationEmails());
    }

    public function progress(): ProgressService
    {
        return new ProgressService($this->pdo(), $this->clock, $this->reservationRepository(), $this->orderStatusSync());
    }

    public function orderParts(): OrderPartsService
    {
        return new OrderPartsService($this->pdo(), $this->clock, $this->reservationRepository(), $this->productionRepository(), $this->audit());
    }

    public function workshopAuth(): WorkshopAuthService
    {
        return new WorkshopAuthService($this->pdo(), $this->clock, $this->audit());
    }

    // Phase 4 -----------------------------------------------------------------

    public function team(): TeamService
    {
        return new TeamService(
            $this->pdo(),
            $this->clock,
            $this->sessions(),
            $this->outbox(),
            $this->settings(),
            $this->audit(),
            new RateLimiter($this->pdo(), $this->clock),
            $this->config->get('ADMIN_URL', 'http://localhost:5181/admin'),
        );
    }

    public function workshop(): WorkshopService
    {
        return new WorkshopService($this->pdo(), $this->clock, $this->audit());
    }

    public function emailTemplates(): EmailTemplates
    {
        return new EmailTemplates($this->pdo(), $this->clock, $this->settings(), $this->audit(), $this->mailServer());
    }

    public function emailLog(): EmailLog
    {
        return new EmailLog($this->pdo(), $this->emailTemplates());
    }

    public function systemStatus(): SystemStatus
    {
        return new SystemStatus($this->pdo(), $this->clock, $this->emailTemplates());
    }

    public function customerAdmin(): CustomerAdminService
    {
        return new CustomerAdminService($this->pdo(), $this->clock, $this->audit());
    }

    public function customerGdpr(): CustomerGdpr
    {
        return new CustomerGdpr($this->pdo(), $this->clock, $this->customerAdmin(), $this->exportStorage(), $this->audit());
    }

    public function stats(): StatsService
    {
        return new StatsService($this->pdo(), $this->clock, $this->settings(), $this->audit());
    }

    /** Export files: EXPORT_DIR, default api/var/exports (outside the web root api/public). */
    public function exportStorage(): ExportStorage
    {
        $dir = $this->config->path('EXPORT_DIR', dirname(__DIR__), dirname(__DIR__) . '/var/exports');

        return new ExportStorage($this->pdo(), $dir);
    }

    public function exportJobs(): ExportJobs
    {
        return new ExportJobs($this->pdo(), $this->clock, $this->exportStorage());
    }

    public function exportWorker(): ExportWorker
    {
        return new ExportWorker(
            $this->pdo(),
            $this->clock,
            $this->exportStorage(),
            new GdprExportWriter($this->customerGdpr()),
            new OrdersExportWriter($this->stats()),
            $this->exportJobs(),
        );
    }
}
