<?php

declare(strict_types=1);

namespace Bakery\Http\Middleware;

use Bakery\Auth\SessionStore;
use Bakery\Http\ApiError;
use Bakery\Http\Cookies;
use Bakery\Support\Tokens;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\MiddlewareInterface;
use Psr\Http\Server\RequestHandlerInterface;

/** Requires a valid staff session; state-changing calls must carry this session's CSRF token. */
final class StaffAuthMiddleware implements MiddlewareInterface
{
    public function __construct(private readonly SessionStore $sessions) {}

    public function process(ServerRequestInterface $request, RequestHandlerInterface $handler): ResponseInterface
    {
        $token = $request->getCookieParams()[Cookies::SESSION] ?? '';
        $session = $this->sessions->find(is_string($token) ? $token : '');
        if ($session === null) {
            throw new ApiError(401, 'unauthenticated', 'Přihlaste se prosím znovu.');
        }
        if (!in_array($request->getMethod(), ['GET', 'HEAD', 'OPTIONS'], true)) {
            $csrf = (string) $request->getAttribute('csrf', '');
            if (!hash_equals($session->csrfHash, Tokens::hash($csrf))) {
                throw new ApiError(403, 'csrf_failed', 'Platnost formuláře vypršela. Obnovte stránku a zkuste to znovu.');
            }
        }

        return $handler->handle($request->withAttribute('staff', $session));
    }
}
