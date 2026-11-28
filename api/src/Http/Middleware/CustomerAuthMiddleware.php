<?php

declare(strict_types=1);

namespace Bakery\Http\Middleware;

use Bakery\Account\CustomerSessionStore;
use Bakery\Http\ApiError;
use Bakery\Http\Cookies;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\MiddlewareInterface;
use Psr\Http\Server\RequestHandlerInterface;

/**
 * Requires a valid customer session (attribute 'customer'). State-changing calls are
 * covered by the global double-submit CSRF check and the Origin allow-list. The token is
 * not bound to the customer session: web and admin share the CSRF cookie, and rotating
 * it on a customer login would break a staff session open in the same browser.
 */
final class CustomerAuthMiddleware implements MiddlewareInterface
{
    public function __construct(private readonly CustomerSessionStore $sessions) {}

    public function process(ServerRequestInterface $request, RequestHandlerInterface $handler): ResponseInterface
    {
        $token = $request->getCookieParams()[Cookies::CUSTOMER_SESSION] ?? '';
        $session = $this->sessions->find(is_string($token) ? $token : '');
        if ($session === null) {
            throw new ApiError(401, 'unauthenticated', 'Přihlaste se prosím.');
        }

        return $handler->handle($request->withAttribute('customer', $session));
    }
}
