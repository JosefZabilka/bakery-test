<?php

declare(strict_types=1);

namespace Bakery\Http\Middleware;

use Bakery\Http\ApiError;
use Bakery\Http\Cookies;
use Bakery\Support\Tokens;
use Bakery\Workshop\WorkshopAuthService;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\MiddlewareInterface;
use Psr\Http\Server\RequestHandlerInterface;

/**
 * Requires the workshop device's PIN session (cookie bakery_workshop). A staff session is not
 * enough: the workshop routes are the device's only surface and the device opens nothing else.
 * State-changing calls must carry the CSRF token bound to this session.
 */
final class WorkshopAuthMiddleware implements MiddlewareInterface
{
    public function __construct(private readonly WorkshopAuthService $auth) {}

    public function process(ServerRequestInterface $request, RequestHandlerInterface $handler): ResponseInterface
    {
        $token = $request->getCookieParams()[Cookies::WORKSHOP] ?? '';
        $session = $this->auth->find(is_string($token) ? $token : '');
        if ($session === null) {
            throw new ApiError(401, 'unauthenticated', 'Přihlaste tablet PINem.');
        }
        if (!in_array($request->getMethod(), ['GET', 'HEAD', 'OPTIONS'], true)) {
            $csrf = (string) $request->getAttribute('csrf', '');
            if (!hash_equals($session->csrfHash, Tokens::hash($csrf))) {
                throw new ApiError(403, 'csrf_failed', 'Platnost přihlášení vypršela. Obnovte stránku a zkuste to znovu.');
            }
        }

        return $handler->handle($request->withAttribute('workshop', $session));
    }
}
