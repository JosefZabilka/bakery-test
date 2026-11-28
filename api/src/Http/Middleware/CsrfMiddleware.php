<?php

declare(strict_types=1);

namespace Bakery\Http\Middleware;

use Bakery\Http\ApiError;
use Bakery\Http\Cookies;
use Bakery\Support\Tokens;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\MiddlewareInterface;
use Psr\Http\Server\RequestHandlerInterface;

/**
 * Double-submit CSRF token plus an Origin allow-list for every state-changing call.
 * The token cookie is readable by the front end, which echoes it in X-CSRF-Token.
 * Staff sessions additionally bind the token (see StaffAuthMiddleware).
 */
final class CsrfMiddleware implements MiddlewareInterface
{
    private const SAFE = ['GET', 'HEAD', 'OPTIONS'];

    /** @param list<string> $allowedOrigins */
    public function __construct(private readonly Cookies $cookies, private readonly array $allowedOrigins) {}

    public function process(ServerRequestInterface $request, RequestHandlerInterface $handler): ResponseInterface
    {
        $cookie = $request->getCookieParams()[Cookies::CSRF] ?? '';
        $cookie = is_string($cookie) ? $cookie : '';

        if (!in_array($request->getMethod(), self::SAFE, true)) {
            $origin = $request->getHeaderLine('Origin');
            if ($origin !== '' && !in_array($origin, $this->allowedOrigins, true)) {
                throw new ApiError(403, 'origin_denied', 'Požadavek z této adresy není povolen.');
            }
            $header = $request->getHeaderLine('X-CSRF-Token');
            if ($cookie === '' || $header === '' || !hash_equals($cookie, $header)) {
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
