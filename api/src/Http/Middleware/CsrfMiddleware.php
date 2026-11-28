<?php

declare(strict_types=1);

namespace Bakery\Http\Middleware;

use Bakery\Http\ApiError;
use Bakery\Http\Cookies;
use Bakery\Settings\OriginPolicy;
use Bakery\Support\Tokens;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\MiddlewareInterface;
use Psr\Http\Server\RequestHandlerInterface;

/**
 * Double-submit CSRF token plus an Origin allow-list for every state-changing call.
 * The token cookie is readable by the front end, which echoes it in X-CSRF-Token.
 * Staff sessions additionally bind the token (see StaffAuthMiddleware).
 *
 * Origins (OriginPolicy): first-party ones may call everything; «Povolené domény» (partner) only
 * the public, customer and /csrf routes. A partner call to /public/* with a valid X-Site-Key
 * needs no cookie pair: a browser doesn't send the API's cookies cross-site, and the Origin
 * header (which pages can't forge) is already checked against the list.
 */
final class CsrfMiddleware implements MiddlewareInterface
{
    private const SAFE = ['GET', 'HEAD', 'OPTIONS'];

    private const PARTNER_PATHS = '#^/api/v1/(public/|auth/|me(/|$)|csrf$)#';

    /** @param \Closure(): OriginPolicy $policy */
    public function __construct(private readonly Cookies $cookies, private readonly \Closure $policy) {}

    public function process(ServerRequestInterface $request, RequestHandlerInterface $handler): ResponseInterface
    {
        $cookie = $request->getCookieParams()[Cookies::CSRF] ?? '';
        $cookie = is_string($cookie) ? $cookie : '';

        if ($request->getAttribute('site_key_invalid') === true) {
            throw new ApiError(401, 'site_key_invalid', 'Klíč webu je neplatný nebo zneplatněný. Vložte na web nový klíč z administrace.');
        }
        if (!in_array($request->getMethod(), self::SAFE, true)) {
            $origin = $request->getHeaderLine('Origin');
            $path = $request->getUri()->getPath();
            $class = null;
            if ($origin !== '') {
                $class = $request->getAttribute('origin_class') ?? ($this->policy)()->classify($origin);
                $partnerOk = $class === OriginPolicy::PARTNER && preg_match(self::PARTNER_PATHS, $path) === 1;
                if ($class !== OriginPolicy::FIRST_PARTY && !$partnerOk) {
                    throw new ApiError(403, 'origin_denied', 'Požadavek z této adresy není povolen.');
                }
            }
            $keyed = $class === OriginPolicy::PARTNER && $request->getAttribute('site_key') !== null && str_starts_with($path, '/api/v1/public/');
            $header = $request->getHeaderLine('X-CSRF-Token');
            if (!$keyed && ($cookie === '' || $header === '' || !hash_equals($cookie, $header))) {
                throw new ApiError(403, 'csrf_failed', 'Platnost formuláře vypršela. Obnovte stránku a zkuste to znovu.');
            }
        }

        if ($cookie === '') {
            $cookie = Tokens::random();
            $request = $request->withCookieParams([Cookies::CSRF => $cookie] + $request->getCookieParams());
            $request = $request->withAttribute('csrf_issued', true);
        }
        $request = $request->withAttribute('csrf', $cookie);
        $response = $handler->handle($request);

        // Login rotates the token itself and marks the response with X-CSRF-Rotated.
        if ($request->getAttribute('csrf_issued') === true && !$response->hasHeader('X-CSRF-Rotated')) {
            $response = $this->cookies->set($response, Cookies::CSRF, $cookie, null, false, 'Strict');
        }

        return $response->withoutHeader('X-CSRF-Rotated');
    }
}
