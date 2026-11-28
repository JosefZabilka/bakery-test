<?php

declare(strict_types=1);

namespace Bakery\Http\Middleware;

use Bakery\Settings\OriginPolicy;
use Bakery\Settings\SiteKeys;
use Bakery\Settings\WebTraffic;
use Psr\Http\Message\ResponseFactoryInterface;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\MiddlewareInterface;
use Psr\Http\Server\RequestHandlerInterface;

/**
 * CORS for websites on other origins (impact §3.3), outermost so error replies carry the
 * headers too. Only the public catalogue/reservation, customer (/auth, /me) and /csrf routes are
 * open cross-origin; /admin never is. It classifies the Origin (attribute `origin_class`),
 * resolves X-Site-Key (`site_key` or `site_key_invalid`; CsrfMiddleware decides) and tallies
 * calls from other origins for «Stav propojení».
 */
final class WebAccessMiddleware implements MiddlewareInterface
{
    private const PATHS = '#^/api/v1/(public/|auth/|me(/|$)|csrf$)#';
    private const ALLOW_HEADERS = 'Content-Type, X-CSRF-Token, X-Site-Key, Idempotency-Key';

    /**
     * @param \Closure(): OriginPolicy $policy
     * @param \Closure(): SiteKeys     $keys
     * @param \Closure(): WebTraffic   $traffic
     */
    public function __construct(
        private readonly ResponseFactoryInterface $responses,
        private readonly \Closure $policy,
        private readonly \Closure $keys,
        private readonly \Closure $traffic,
    ) {}

    public function process(ServerRequestInterface $request, RequestHandlerInterface $handler): ResponseInterface
    {
        $origin = $request->getHeaderLine('Origin');
        $path = $request->getUri()->getPath();
        if ($origin === '' || preg_match(self::PATHS, $path) !== 1) {
            return $handler->handle($request);
        }
        try {
            $class = ($this->policy)()->classify($origin);
        } catch (\Throwable $e) {
            // DB down: no CORS grant; the routes report the outage themselves.
            error_log('[api] origin policy: ' . $e->getMessage());
            $class = OriginPolicy::DENIED;
        }
        $allowed = $class !== OriginPolicy::DENIED;

        if ($request->getMethod() === 'OPTIONS' && $request->hasHeader('Access-Control-Request-Method')) {
            $response = $this->responses->createResponse($allowed ? 204 : 403);
            if ($allowed) {
                $response = $this->grant($response, $origin)
                    ->withHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE')
                    ->withHeader('Access-Control-Allow-Headers', self::ALLOW_HEADERS)
                    ->withHeader('Access-Control-Max-Age', '600');
            }

            return $response->withAddedHeader('Vary', 'Origin');
        }

        $request = $request->withAttribute('origin_class', $class);
        $siteKey = null;
        $header = $request->getHeaderLine('X-Site-Key');
        if ($header !== '') {
            $siteKey = ($this->keys)()->resolve($header);
            $request = $siteKey === null ? $request->withAttribute('site_key_invalid', true) : $request->withAttribute('site_key', $siteKey);
        }

        $response = $handler->handle($request);

        if ($class !== OriginPolicy::FIRST_PARTY || $siteKey !== null) {
            $accepted = $allowed && $response->getStatusCode() !== 403 && $request->getAttribute('site_key_invalid') !== true;
            $reservation = $accepted && $request->getMethod() === 'POST' && $path === '/api/v1/public/reservations' && $response->getStatusCode() === 201;
            try {
                ($this->traffic)()->record($origin, $accepted, $siteKey['id'] ?? null, $reservation);
            } catch (\Throwable $e) {
                error_log('[api] web traffic: ' . $e->getMessage());
            }
        }

        return ($allowed ? $this->grant($response, $origin) : $response)->withAddedHeader('Vary', 'Origin');
    }

    private function grant(ResponseInterface $response, string $origin): ResponseInterface
    {
        return $response
            ->withHeader('Access-Control-Allow-Origin', $origin)
            ->withHeader('Access-Control-Allow-Credentials', 'true');
    }
}
