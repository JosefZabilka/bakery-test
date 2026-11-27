<?php

declare(strict_types=1);

namespace Bakery;

use Bakery\Http\Action\HealthAction;
use Bakery\Http\Action\StaffAuthActions;
use Bakery\Http\Middleware\CsrfMiddleware;
use Bakery\Http\Middleware\ErrorMiddleware;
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
            // Phase 1: admin routes go into a group with ->add(new RequirePermission(...))->add($staffOnly).
        });

        $app->addBodyParsingMiddleware();
        $app->add(new CsrfMiddleware($services->cookies(), $services->config->list('ALLOWED_ORIGINS')));
        $app->add(new SecurityHeadersMiddleware());
        $app->addRoutingMiddleware();
        $app->add(new ErrorMiddleware($responses, $services->config->get('APP_ENV', 'prod') === 'dev'));

        return $app;
    }
}
