<?php

declare(strict_types=1);

namespace Bakery;

use Bakery\Auth\Permissions as P;
use Bakery\Http\Action\AdminActions;
use Bakery\Http\Action\CustomerActions;
use Bakery\Http\Action\CustomerAdminActions;
use Bakery\Http\Action\DeliveryActions;
use Bakery\Http\Action\HealthAction;
use Bakery\Http\Action\ProductionActions;
use Bakery\Http\Action\SettingsActions;
use Bakery\Http\Action\ShopActions;
use Bakery\Http\Action\StaffAuthActions;
use Bakery\Http\Action\StatsActions;
use Bakery\Http\Action\TeamActions;
use Bakery\Http\Action\WorkshopActions;
use Bakery\Http\Middleware\CsrfMiddleware;
use Bakery\Http\Middleware\CustomerAuthMiddleware;
use Bakery\Http\Middleware\ErrorMiddleware;
use Bakery\Http\Middleware\RequirePermission;
use Bakery\Http\Middleware\SecurityHeadersMiddleware;
use Bakery\Http\Middleware\StaffAuthMiddleware;
use Bakery\Http\Middleware\WebAccessMiddleware;
use Bakery\Http\Middleware\WorkshopAuthMiddleware;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Slim\App;
use Slim\Factory\AppFactory as SlimAppFactory;
use Slim\Routing\RouteCollectorProxy;

final class AppFactory
{
    /** @return App<\Psr\Container\ContainerInterface|null> */
    public static function create(Services $services): App
    {
        date_default_timezone_set($services->config->get('APP_TZ', 'Europe/Prague'));
        $app = SlimAppFactory::create();
        $responses = $app->getResponseFactory();

        // Lazy: building the app (and /health) must not fail when the DB is down.
        $auth = static fn(): StaffAuthActions => new StaffAuthActions($services->staffAuth(), $services->sessions(), $services->cookies(), $services);
        $staffOnly = new class ($services) implements \Psr\Http\Server\MiddlewareInterface {
            public function __construct(private readonly Services $services) {}

            public function process(ServerRequestInterface $request, \Psr\Http\Server\RequestHandlerInterface $handler): ResponseInterface
            {
                return (new StaffAuthMiddleware($this->services->sessions()))->process($request, $handler);
            }
        };

        $app->group('/api/v1', function (RouteCollectorProxy $v1) use ($services, $auth, $staffOnly): void {
            $v1->get('/health', new HealthAction(static fn(): \PDO => $services->pdo(), $services->clock));
            $v1->get('/csrf', static fn($rq, $rs) => $auth()->csrf($rq, $rs));

            $v1->group('/admin/auth', function (RouteCollectorProxy $g) use ($auth, $staffOnly): void {
                $g->post('/login', static fn($rq, $rs) => $auth()->login($rq, $rs));
                $g->post('/forgot-password', static fn($rq, $rs) => $auth()->forgotPassword($rq, $rs));
                $g->post('/reset-password', static fn($rq, $rs) => $auth()->resetPassword($rq, $rs));
                $g->post('/logout', static fn($rq, $rs) => $auth()->logout($rq, $rs))->add($staffOnly);
                $g->get('/me', static fn($rq, $rs) => $auth()->me($rq, $rs))->add($staffOnly);
            });
            // Staff accept-invite page (no session yet; the token is the credential).
            $team = static fn(): TeamActions => new TeamActions($services);
            $token = '{token:[A-Za-z0-9_-]{20,100}}';
            $v1->get("/admin/invitations/{$token}", static fn($rq, $rs, $a) => $team()->invitation($rq, $rs, $a));
            $v1->post("/admin/invitations/{$token}/accept", static fn($rq, $rs, $a) => $auth()->acceptInvitation($rq, $rs, $a));

            $shop = static fn(): ShopActions => new ShopActions($services);
            $delivery = static fn(): DeliveryActions => new DeliveryActions($services);
            $v1->group('/public', function (RouteCollectorProxy $g) use ($shop, $delivery): void {
                $g->get('/delivery', static fn($rq, $rs) => $delivery()->rules($rq, $rs));
                $g->get('/delivery-slots', static fn($rq, $rs) => $delivery()->slots($rq, $rs));
                $g->get('/delivery-days', static fn($rq, $rs) => $delivery()->days($rq, $rs));
                $g->get('/settings', static fn($rq, $rs) => $shop()->settings($rq, $rs));
                $g->get('/days', static fn($rq, $rs) => $shop()->days($rq, $rs));
                $g->get('/products', static fn($rq, $rs) => $shop()->products($rq, $rs));
                $g->get('/products/{slug:[a-z0-9-]{1,140}}', static fn($rq, $rs, $a) => $shop()->product($rq, $rs, $a));
                $g->get('/categories', static fn($rq, $rs) => $shop()->categories($rq, $rs));
                $g->get('/categories/{slug:[a-z0-9-]{1,32}}', static fn($rq, $rs, $a) => $shop()->category($rq, $rs, $a));
                $g->get('/search', static fn($rq, $rs) => $shop()->search($rq, $rs));
                $g->get('/home', static fn($rq, $rs) => $shop()->home($rq, $rs));
                $g->get('/pickup-windows', static fn($rq, $rs) => $shop()->windows($rq, $rs));
                $g->post('/cart/validate', static fn($rq, $rs) => $shop()->validateCart($rq, $rs));
                $g->post('/reservations', static fn($rq, $rs) => $shop()->createReservation($rq, $rs));
                $g->get('/reservations/{number:[0-9]{1,10}}.ics', static fn($rq, $rs, $a) => $shop()->ics($rq, $rs, $a));
                $g->get('/reservations/{number:[0-9]{1,10}}', static fn($rq, $rs, $a) => $shop()->reservation($rq, $rs, $a));
                $g->post('/reservations/{number:[0-9]{1,10}}/cancel', static fn($rq, $rs, $a) => $shop()->cancel($rq, $rs, $a));
            });

            // Customer accounts (phase 3). Profile routes need a customer session.
            $customer = static fn(): CustomerActions => new CustomerActions($services);
            $customerOnly = new class ($services) implements \Psr\Http\Server\MiddlewareInterface {
                public function __construct(private readonly Services $services) {}

                public function process(ServerRequestInterface $request, \Psr\Http\Server\RequestHandlerInterface $handler): ResponseInterface
                {
                    return (new CustomerAuthMiddleware($this->services->customerSessions()))->process($request, $handler);
                }
            };
            $v1->group('/auth', function (RouteCollectorProxy $g) use ($customer, $customerOnly): void {
                $g->get('/session', static fn($rq, $rs) => $customer()->session($rq, $rs));
                $g->post('/register', static fn($rq, $rs) => $customer()->register($rq, $rs));
                $g->post('/login', static fn($rq, $rs) => $customer()->login($rq, $rs));
                $g->post('/logout', static fn($rq, $rs) => $customer()->logout($rq, $rs))->add($customerOnly);
                $g->post('/verify-email', static fn($rq, $rs) => $customer()->verifyEmail($rq, $rs));
                $g->post('/resend-verification', static fn($rq, $rs) => $customer()->resendVerification($rq, $rs));
                $g->post('/forgot-password', static fn($rq, $rs) => $customer()->forgotPassword($rq, $rs));
                $g->post('/reset-password', static fn($rq, $rs) => $customer()->resetPassword($rq, $rs));
            });
            $v1->group('/me', function (RouteCollectorProxy $g) use ($customer): void {
                $number = '{number:[0-9]{1,10}}';
                $g->get('', static fn($rq, $rs) => $customer()->me($rq, $rs));
                $g->patch('', static fn($rq, $rs) => $customer()->updateMe($rq, $rs));
                $g->get('/reservations', static fn($rq, $rs) => $customer()->reservations($rq, $rs));
                $g->get("/reservations/{$number}", static fn($rq, $rs, $a) => $customer()->reservation($rq, $rs, $a));
                $g->patch("/reservations/{$number}", static fn($rq, $rs, $a) => $customer()->updateReservation($rq, $rs, $a));
                $g->post("/reservations/{$number}/cancel", static fn($rq, $rs, $a) => $customer()->cancel($rq, $rs, $a));
                $g->post("/reservations/{$number}/validate", static fn($rq, $rs, $a) => $customer()->validateEdit($rq, $rs, $a));
                $g->post("/reservations/{$number}/reorder", static fn($rq, $rs, $a) => $customer()->reorder($rq, $rs, $a));
                $g->get('/favourites', static fn($rq, $rs) => $customer()->favourites($rq, $rs));
            })->add($customerOnly);

            // Workshop app (phase 5): the shared device's PIN session, never a staff session.
            $workshop = static fn(): WorkshopActions => new WorkshopActions($services);
            $deviceOnly = new class ($services) implements \Psr\Http\Server\MiddlewareInterface {
                public function __construct(private readonly Services $services) {}

                public function process(ServerRequestInterface $request, \Psr\Http\Server\RequestHandlerInterface $handler): ResponseInterface
                {
                    return (new WorkshopAuthMiddleware($this->services->workshopAuth()))->process($request, $handler);
                }
            };
            $v1->group('/workshop', function (RouteCollectorProxy $g) use ($workshop, $deviceOnly): void {
                $id = '{id:[0-9]{1,10}}';
                $g->post('/auth/pin', static fn($rq, $rs) => $workshop()->signIn($rq, $rs));
                $g->get('/auth/session', static fn($rq, $rs) => $workshop()->session($rq, $rs));
                $g->post('/auth/logout', static fn($rq, $rs) => $workshop()->signOut($rq, $rs))->add($deviceOnly);
                $g->get('/bakers', static fn($rq, $rs) => $workshop()->bakers($rq, $rs))->add($deviceOnly);
                $g->get('/orders', static fn($rq, $rs) => $workshop()->orders($rq, $rs))->add($deviceOnly);
                $g->get("/orders/{$id}", static fn($rq, $rs, $a) => $workshop()->order($rq, $rs, $a))->add($deviceOnly);
                $g->post('/ticks', static fn($rq, $rs) => $workshop()->ticks($rq, $rs))->add($deviceOnly);
                $g->post("/parts/{$id}/{action:done|reopen}", static fn($rq, $rs, $a) => $workshop()->partAction($rq, $rs, $a))->add($deviceOnly);
            });

            // Admin: every route needs a staff session (CSRF bound to it) and its permission.
            $admin = static fn(): AdminActions => new AdminActions($services);
            $can = static fn(string $permission, string ...$or): RequirePermission => new RequirePermission($permission, ...$or);
            $customers = static fn(): CustomerAdminActions => new CustomerAdminActions($services);
            $stats = static fn(): StatsActions => new StatsActions($services);
            $settings = static fn(): SettingsActions => new SettingsActions($services);
            $production = static fn(): ProductionActions => new ProductionActions($services);
            $v1->group('/admin', function (RouteCollectorProxy $g) use ($admin, $can, $team, $customers, $stats, $settings, $production, $delivery): void {
                $id = '{id:[0-9]{1,10}}';
                $date = '{date:[0-9]{4}-[0-9]{2}-[0-9]{2}}';
                $g->get('/reservations', static fn($rq, $rs) => $admin()->reservations($rq, $rs))->add($can(P::RESERVATIONS_VIEW));
                $g->get("/reservations/{$id}", static fn($rq, $rs, $a) => $admin()->reservation($rq, $rs, $a))->add($can(P::RESERVATIONS_VIEW));
                $g->post('/reservations', static fn($rq, $rs) => $admin()->createReservation($rq, $rs))->add($can(P::RESERVATIONS_MANAGE));
                $g->patch("/reservations/{$id}", static fn($rq, $rs, $a) => $admin()->updateReservation($rq, $rs, $a))->add($can(P::RESERVATIONS_MANAGE));
                $g->post("/reservations/{$id}/{action:confirm|hand-over|cancel|restore|undo|ready|no-show}", static fn($rq, $rs, $a) => $admin()->reservationAction($rq, $rs, $a))
                    ->add($can(P::RESERVATIONS_MANAGE));
                // Prodej na prodejně (T-1104): walk-in sales, same right as writing reservations.
                $g->get('/store-sales', static fn($rq, $rs) => $admin()->storeSales($rq, $rs))->add($can(P::RESERVATIONS_MANAGE));
                $g->post('/store-sales', static fn($rq, $rs) => $admin()->createStoreSale($rq, $rs))->add($can(P::RESERVATIONS_MANAGE));
                $g->get("/store-sales/{$id}", static fn($rq, $rs, $a) => $admin()->storeSale($rq, $rs, $a))->add($can(P::RESERVATIONS_MANAGE));
                $g->put("/store-sales/{$id}", static fn($rq, $rs, $a) => $admin()->updateStoreSale($rq, $rs, $a))->add($can(P::RESERVATIONS_MANAGE));
                $g->post("/store-sales/{$id}/void", static fn($rq, $rs, $a) => $admin()->voidStoreSale($rq, $rs, $a))->add($can(P::RESERVATIONS_MANAGE));
                // Phase 6: delivery requests (D06) and «Doručení» settings (D11–D19).
                $g->get('/delivery-requests', static fn($rq, $rs) => $delivery()->requests($rq, $rs))->add($can(P::RESERVATIONS_VIEW));
                $g->post("/reservations/{$id}/delivery/{action:accept|decline|dispatch|delivered}", static fn($rq, $rs, $a) => $delivery()->step($rq, $rs, $a))
                    ->add($can(P::RESERVATIONS_MANAGE));
                $g->get('/settings/delivery', static fn($rq, $rs) => $delivery()->settings($rq, $rs))->add($can(P::DELIVERY_MANAGE));
                $g->put('/settings/delivery', static fn($rq, $rs) => $delivery()->saveSettings($rq, $rs))->add($can(P::DELIVERY_MANAGE));
                $g->get('/customers/lookup', static fn($rq, $rs) => $admin()->customerLookup($rq, $rs))->add($can(P::RESERVATIONS_VIEW));

                $g->get('/production', static fn($rq, $rs) => $admin()->production($rq, $rs))->add($can(P::PRODUCTION_VIEW));
                $g->put("/production/{$date}/estimates", static fn($rq, $rs, $a) => $admin()->saveEstimates($rq, $rs, $a))->add($can(P::PRODUCTION_MANAGE));
                $g->put("/production/{$date}/estimates/{productId:[0-9]+}/baked", static fn($rq, $rs, $a) => $admin()->estimateBaked($rq, $rs, $a))->add($can(P::PRODUCTION_MANAGE));
                // «Peče: …» on Výroba (P02): the same list the workshop device reads.
                $g->get('/production/bakers', static fn($rq, $rs) => $team()->bakers($rq, $rs))->add($can(P::PRODUCTION_VIEW));
                // Phase 5: Velké objednávky, split into parts, ticks from the admin.
                $g->get('/large-orders', static fn($rq, $rs) => $production()->largeOrders($rq, $rs))->add($can(P::PRODUCTION_VIEW));
                $g->put("/reservations/{$id}/parts", static fn($rq, $rs, $a) => $production()->saveParts($rq, $rs, $a))->add($can(P::PRODUCTION_MANAGE));
                $g->post("/items/{$id}/status", static fn($rq, $rs, $a) => $production()->itemStatus($rq, $rs, $a))->add($can(P::PRODUCTION_MANAGE));
                $g->post("/parts/{$id}/{action:done|reopen}", static fn($rq, $rs, $a) => $production()->partAction($rq, $rs, $a))->add($can(P::PRODUCTION_MANAGE));

                $g->get('/products', static fn($rq, $rs) => $admin()->products($rq, $rs))->add($can(P::PRODUCTS_MANAGE));
                $g->post('/products', static fn($rq, $rs) => $admin()->createProduct($rq, $rs))->add($can(P::PRODUCTS_MANAGE));
                $g->get("/products/{$id}", static fn($rq, $rs, $a) => $admin()->product($rq, $rs, $a))->add($can(P::PRODUCTS_MANAGE));
                $g->patch("/products/{$id}", static fn($rq, $rs, $a) => $admin()->updateProduct($rq, $rs, $a))->add($can(P::PRODUCTS_MANAGE));
                $g->delete("/products/{$id}", static fn($rq, $rs, $a) => $admin()->deleteProduct($rq, $rs, $a))->add($can(P::PRODUCTS_MANAGE));
                $g->post("/products/{$id}/restore", static fn($rq, $rs, $a) => $admin()->restoreProduct($rq, $rs, $a))->add($can(P::PRODUCTS_MANAGE));
                $g->post("/products/{$id}/photo", static fn($rq, $rs, $a) => $admin()->productPhoto($rq, $rs, $a))->add($can(P::PRODUCTS_MANAGE));
                $g->put("/products/{$id}/limits/{$date}", static fn($rq, $rs, $a) => $admin()->productDayLimit($rq, $rs, $a))->add($can(P::PRODUCTS_MANAGE));

                // Kategorie (T-1193): the list serves both Produkty › Kategorie and Kategorie na webu.
                $g->get('/categories', static fn($rq, $rs) => $admin()->categories($rq, $rs))->add($can(P::PRODUCTS_MANAGE, P::WEB_MANAGE));
                $g->post('/categories', static fn($rq, $rs) => $admin()->createCategory($rq, $rs))->add($can(P::PRODUCTS_MANAGE));
                $g->put('/categories/order', static fn($rq, $rs) => $admin()->reorderCategories($rq, $rs))->add($can(P::PRODUCTS_MANAGE));
                $g->patch("/categories/{$id}", static fn($rq, $rs, $a) => $admin()->renameCategory($rq, $rs, $a))->add($can(P::PRODUCTS_MANAGE));
                $g->post("/categories/{$id}/{action:archive|restore}", static fn($rq, $rs, $a) => $admin()->archiveCategory($rq, $rs, $a))->add($can(P::PRODUCTS_MANAGE));
                $g->delete("/categories/{$id}", static fn($rq, $rs, $a) => $admin()->deleteCategory($rq, $rs, $a))->add($can(P::PRODUCTS_MANAGE));
                $g->get("/categories/{$id}", static fn($rq, $rs, $a) => $admin()->category($rq, $rs, $a))->add($can(P::WEB_MANAGE));
                $g->put("/categories/{$id}", static fn($rq, $rs, $a) => $admin()->updateCategory($rq, $rs, $a))->add($can(P::WEB_MANAGE));
                $g->post("/categories/{$id}/photo", static fn($rq, $rs, $a) => $admin()->categoryPhoto($rq, $rs, $a))->add($can(P::WEB_MANAGE));

                $g->get('/settings/pickup', static fn($rq, $rs) => $admin()->pickupSettings($rq, $rs))->add($can(P::PICKUP_MANAGE));
                $g->put('/settings/pickup', static fn($rq, $rs) => $admin()->savePickupSettings($rq, $rs))->add($can(P::PICKUP_MANAGE));
                $g->get('/closed-days', static fn($rq, $rs) => $admin()->closedDays($rq, $rs))->add($can(P::PICKUP_MANAGE));
                $g->post('/closed-days', static fn($rq, $rs) => $admin()->addClosedDay($rq, $rs))->add($can(P::PICKUP_MANAGE));
                $g->delete("/closed-days/{$date}", static fn($rq, $rs, $a) => $admin()->removeClosedDay($rq, $rs, $a))->add($can(P::PICKUP_MANAGE));

                // Phase 4: Uživatelé, Role, Dílna (owner: users.manage).
                $g->get('/users', static fn($rq, $rs) => $team()->users($rq, $rs))->add($can(P::USERS_MANAGE));
                $g->post('/users', static fn($rq, $rs) => $team()->invite($rq, $rs))->add($can(P::USERS_MANAGE));
                $g->patch("/users/{$id}", static fn($rq, $rs, $a) => $team()->updateUser($rq, $rs, $a))->add($can(P::USERS_MANAGE));
                $g->post("/users/{$id}/resend-invite", static fn($rq, $rs, $a) => $team()->resendInvite($rq, $rs, $a))->add($can(P::USERS_MANAGE));
                $g->get('/roles', static fn($rq, $rs) => $team()->roles($rq, $rs))->add($can(P::USERS_MANAGE));
                $g->get('/workshop', static fn($rq, $rs) => $team()->workshop($rq, $rs))->add($can(P::USERS_MANAGE));
                $g->put('/workshop/pin', static fn($rq, $rs) => $team()->workshopPin($rq, $rs))->add($can(P::USERS_MANAGE));
                $g->get('/workshop/bakers', static fn($rq, $rs) => $team()->bakers($rq, $rs))->add($can(P::USERS_MANAGE));
                $g->put('/workshop/bakers', static fn($rq, $rs) => $team()->saveBakers($rq, $rs))->add($can(P::USERS_MANAGE));

                // E-maily, Zprávy, Stav systému, large-order threshold.
                $g->get('/email-templates', static fn($rq, $rs) => $team()->emailTemplates($rq, $rs))->add($can(P::SETTINGS_MANAGE));
                $g->patch('/email-templates/{key:E0[1-8]}', static fn($rq, $rs, $a) => $team()->updateEmailTemplate($rq, $rs, $a))->add($can(P::SETTINGS_MANAGE));
                $g->get('/email-log', static fn($rq, $rs) => $team()->emailLog($rq, $rs))->add($can(P::MESSAGES_VIEW));
                $g->get('/system-status', static fn($rq, $rs) => $team()->systemStatus($rq, $rs))->add($can(P::SYSTEM_VIEW));
                $g->get('/settings/large-orders', static fn($rq, $rs) => $team()->largeOrders($rq, $rs))->add($can(P::SETTINGS_MANAGE));
                $g->put('/settings/large-orders', static fn($rq, $rs) => $team()->saveLargeOrders($rq, $rs))->add($can(P::SETTINGS_MANAGE));

                // Nastavení (goal #32): Pekárna, Vzhled, Propojení s webem = owner (web.manage); Odesílání = settings.manage.
                $g->get('/settings', static fn($rq, $rs) => $settings()->all($rq, $rs))->add($can(P::SETTINGS_MANAGE));
                $g->get('/settings/{group:bakery|appearance|web}', static fn($rq, $rs, $a) => $settings()->group($rq, $rs, $a))->add($can(P::WEB_MANAGE));
                $g->put('/settings/{group:bakery|appearance|web}', static fn($rq, $rs, $a) => $settings()->save($rq, $rs, $a))->add($can(P::WEB_MANAGE));
                $g->post('/settings/appearance/{key:logo|storefront_photo}', static fn($rq, $rs, $a) => $settings()->uploadMedia($rq, $rs, $a))->add($can(P::WEB_MANAGE));
                $g->delete('/settings/appearance/{key:logo|storefront_photo}', static fn($rq, $rs, $a) => $settings()->removeMedia($rq, $rs, $a))->add($can(P::WEB_MANAGE));
                $g->get('/settings/{group:email}', static fn($rq, $rs, $a) => $settings()->group($rq, $rs, $a))->add($can(P::SETTINGS_MANAGE));
                $g->put('/settings/{group:email}', static fn($rq, $rs, $a) => $settings()->save($rq, $rs, $a))->add($can(P::SETTINGS_MANAGE));
                $g->post('/settings/email/test', static fn($rq, $rs) => $settings()->testEmail($rq, $rs))->add($can(P::SETTINGS_MANAGE));
                $g->get('/site-keys', static fn($rq, $rs) => $settings()->siteKeys($rq, $rs))->add($can(P::WEB_MANAGE));
                $g->post('/site-keys', static fn($rq, $rs) => $settings()->createSiteKey($rq, $rs))->add($can(P::WEB_MANAGE));
                $g->post("/site-keys/{$id}/revoke", static fn($rq, $rs, $a) => $settings()->revokeSiteKey($rq, $rs, $a))->add($can(P::WEB_MANAGE));
                $g->get('/web-connection', static fn($rq, $rs) => $settings()->connection($rq, $rs))->add($can(P::WEB_MANAGE));
                $g->post('/web-connection/check', static fn($rq, $rs) => $settings()->checkConnection($rq, $rs))->add($can(P::WEB_MANAGE));

                // Zákazníci.
                $g->get('/customers', static fn($rq, $rs) => $customers()->list($rq, $rs))->add($can(P::CUSTOMERS_VIEW));
                $g->get("/customers/{$id}", static fn($rq, $rs, $a) => $customers()->detail($rq, $rs, $a))->add($can(P::CUSTOMERS_VIEW));
                $g->get("/customers/{$id}/orders", static fn($rq, $rs, $a) => $customers()->orders($rq, $rs, $a))->add($can(P::CUSTOMERS_VIEW));
                $g->patch("/customers/{$id}", static fn($rq, $rs, $a) => $customers()->update($rq, $rs, $a))->add($can(P::CUSTOMERS_MANAGE));
                $g->post("/customers/{$id}/{action:block|unblock}", static fn($rq, $rs, $a) => $customers()->block($rq, $rs, $a))->add($can(P::CUSTOMERS_MANAGE));
                $g->post("/customers/{$id}/export", static fn($rq, $rs, $a) => $customers()->export($rq, $rs, $a))->add($can(P::CUSTOMERS_GDPR));
                $g->post("/customers/{$id}/anonymise", static fn($rq, $rs, $a) => $customers()->anonymise($rq, $rs, $a))->add($can(P::CUSTOMERS_GDPR));
                $g->delete("/customers/{$id}", static fn($rq, $rs, $a) => $customers()->delete($rq, $rs, $a))->add($can(P::CUSTOMERS_GDPR));
                // Export jobs: the job's type decides the permission (customers.gdpr / stats.export), checked in ExportJobs.
                $g->get("/exports/{$id}", static fn($rq, $rs, $a) => $customers()->job($rq, $rs, $a));
                $g->get("/exports/{$id}/download", static fn($rq, $rs, $a) => $customers()->download($rq, $rs, $a));

                // Statistiky objednávek.
                $g->get('/stats/summary', static fn($rq, $rs) => $stats()->summary($rq, $rs))->add($can(P::STATS_VIEW));
                $g->get('/stats/series', static fn($rq, $rs) => $stats()->series($rq, $rs))->add($can(P::STATS_VIEW));
                $g->get('/stats/top-products', static fn($rq, $rs) => $stats()->topProducts($rq, $rs))->add($can(P::STATS_VIEW));
                $g->get('/stats/heatmap', static fn($rq, $rs) => $stats()->heatmap($rq, $rs))->add($can(P::STATS_VIEW));
                $g->get('/stats/large-orders', static fn($rq, $rs) => $stats()->largeOrders($rq, $rs))->add($can(P::STATS_VIEW));
                $g->post('/stats/export', static fn($rq, $rs) => $stats()->export($rq, $rs))->add($can(P::STATS_EXPORT));
            })->add($staffOnly);
        });

        $app->addBodyParsingMiddleware();
        $app->add(new CsrfMiddleware($services->cookies(), static fn() => $services->originPolicy()));
        $app->add(new SecurityHeadersMiddleware());
        $app->addRoutingMiddleware();
        $app->add(new ErrorMiddleware($responses, $services->config->get('APP_ENV', 'prod') === 'dev'));
        // Outermost, so error replies to an allowed origin carry the CORS headers too.
        $app->add(new WebAccessMiddleware(
            $responses,
            static fn() => $services->originPolicy(),
            static fn() => $services->siteKeys(),
            static fn() => $services->webTraffic(),
        ));

        return $app;
    }
}
