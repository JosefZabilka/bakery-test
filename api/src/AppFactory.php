<?php

declare(strict_types=1);

namespace Bakery;

use Bakery\Auth\Permissions as P;
use Bakery\Http\Action\AdminActions;
use Bakery\Http\Action\CustomerActions;
use Bakery\Http\Action\HealthAction;
use Bakery\Http\Action\ShopActions;
use Bakery\Http\Action\StaffAuthActions;
use Bakery\Http\Middleware\CsrfMiddleware;
use Bakery\Http\Middleware\CustomerAuthMiddleware;
use Bakery\Http\Middleware\ErrorMiddleware;
use Bakery\Http\Middleware\RequirePermission;
use Bakery\Http\Middleware\SecurityHeadersMiddleware;
use Bakery\Http\Middleware\StaffAuthMiddleware;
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
        $auth = static fn(): StaffAuthActions => new StaffAuthActions($services->staffAuth(), $services->sessions(), $services->cookies());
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

            $shop = static fn(): ShopActions => new ShopActions($services);
            $v1->group('/public', function (RouteCollectorProxy $g) use ($shop): void {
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

            // Admin: every route needs a staff session (CSRF bound to it) and its permission.
            $admin = static fn(): AdminActions => new AdminActions($services);
            $can = static fn(string $permission): RequirePermission => new RequirePermission($permission);
            $v1->group('/admin', function (RouteCollectorProxy $g) use ($admin, $can): void {
                $id = '{id:[0-9]{1,10}}';
                $date = '{date:[0-9]{4}-[0-9]{2}-[0-9]{2}}';
                $g->get('/reservations', static fn($rq, $rs) => $admin()->reservations($rq, $rs))->add($can(P::RESERVATIONS_VIEW));
                $g->get("/reservations/{$id}", static fn($rq, $rs, $a) => $admin()->reservation($rq, $rs, $a))->add($can(P::RESERVATIONS_VIEW));
                $g->post('/reservations', static fn($rq, $rs) => $admin()->createReservation($rq, $rs))->add($can(P::RESERVATIONS_MANAGE));
                $g->patch("/reservations/{$id}", static fn($rq, $rs, $a) => $admin()->updateReservation($rq, $rs, $a))->add($can(P::RESERVATIONS_MANAGE));
                $g->post("/reservations/{$id}/{action:confirm|hand-over|cancel|restore|undo}", static fn($rq, $rs, $a) => $admin()->reservationAction($rq, $rs, $a))
                    ->add($can(P::RESERVATIONS_MANAGE));
                $g->get('/customers/lookup', static fn($rq, $rs) => $admin()->customerLookup($rq, $rs))->add($can(P::RESERVATIONS_VIEW));

                $g->get('/production', static fn($rq, $rs) => $admin()->production($rq, $rs))->add($can(P::PRODUCTION_VIEW));
                $g->put("/production/{$date}/estimates", static fn($rq, $rs, $a) => $admin()->saveEstimates($rq, $rs, $a))->add($can(P::PRODUCTION_MANAGE));

                $g->get('/products', static fn($rq, $rs) => $admin()->products($rq, $rs))->add($can(P::PRODUCTS_MANAGE));
                $g->post('/products', static fn($rq, $rs) => $admin()->createProduct($rq, $rs))->add($can(P::PRODUCTS_MANAGE));
                $g->get("/products/{$id}", static fn($rq, $rs, $a) => $admin()->product($rq, $rs, $a))->add($can(P::PRODUCTS_MANAGE));
                $g->patch("/products/{$id}", static fn($rq, $rs, $a) => $admin()->updateProduct($rq, $rs, $a))->add($can(P::PRODUCTS_MANAGE));
                $g->delete("/products/{$id}", static fn($rq, $rs, $a) => $admin()->deleteProduct($rq, $rs, $a))->add($can(P::PRODUCTS_MANAGE));
                $g->post("/products/{$id}/restore", static fn($rq, $rs, $a) => $admin()->restoreProduct($rq, $rs, $a))->add($can(P::PRODUCTS_MANAGE));
                $g->post("/products/{$id}/photo", static fn($rq, $rs, $a) => $admin()->productPhoto($rq, $rs, $a))->add($can(P::PRODUCTS_MANAGE));
                $g->put("/products/{$id}/limits/{$date}", static fn($rq, $rs, $a) => $admin()->productDayLimit($rq, $rs, $a))->add($can(P::PRODUCTS_MANAGE));

                $g->get('/categories', static fn($rq, $rs) => $admin()->categories($rq, $rs))->add($can(P::WEB_MANAGE));
                $g->get("/categories/{$id}", static fn($rq, $rs, $a) => $admin()->category($rq, $rs, $a))->add($can(P::WEB_MANAGE));
                $g->put("/categories/{$id}", static fn($rq, $rs, $a) => $admin()->updateCategory($rq, $rs, $a))->add($can(P::WEB_MANAGE));
                $g->post("/categories/{$id}/photo", static fn($rq, $rs, $a) => $admin()->categoryPhoto($rq, $rs, $a))->add($can(P::WEB_MANAGE));

                $g->get('/settings/pickup', static fn($rq, $rs) => $admin()->pickupSettings($rq, $rs))->add($can(P::PICKUP_MANAGE));
                $g->put('/settings/pickup', static fn($rq, $rs) => $admin()->savePickupSettings($rq, $rs))->add($can(P::PICKUP_MANAGE));
                $g->get('/closed-days', static fn($rq, $rs) => $admin()->closedDays($rq, $rs))->add($can(P::PICKUP_MANAGE));
                $g->post('/closed-days', static fn($rq, $rs) => $admin()->addClosedDay($rq, $rs))->add($can(P::PICKUP_MANAGE));
                $g->delete("/closed-days/{$date}", static fn($rq, $rs, $a) => $admin()->removeClosedDay($rq, $rs, $a))->add($can(P::PICKUP_MANAGE));
            })->add($staffOnly);
        });

        $app->addBodyParsingMiddleware();
        $app->add(new CsrfMiddleware($services->cookies(), $services->config->list('ALLOWED_ORIGINS')));
        $app->add(new SecurityHeadersMiddleware());
        $app->addRoutingMiddleware();
        $app->add(new ErrorMiddleware($responses, $services->config->get('APP_ENV', 'prod') === 'dev'));

        return $app;
    }
}
