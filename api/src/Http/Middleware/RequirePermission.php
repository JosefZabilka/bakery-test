<?php

declare(strict_types=1);

namespace Bakery\Http\Middleware;

use Bakery\Auth\StaffSession;
use Bakery\Http\ApiError;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\MiddlewareInterface;
use Psr\Http\Server\RequestHandlerInterface;

/** Route-level permission check (role → permission map). Add after StaffAuthMiddleware. */
final class RequirePermission implements MiddlewareInterface
{
    public function __construct(private readonly string $permission) {}

    public function process(ServerRequestInterface $request, RequestHandlerInterface $handler): ResponseInterface
    {
        $staff = $request->getAttribute('staff');
        if (!$staff instanceof StaffSession) {
            throw new ApiError(401, 'unauthenticated', 'Přihlaste se prosím znovu.');
        }
        if (!$staff->can($this->permission)) {
            throw new ApiError(403, 'forbidden', 'K této akci nemáte oprávnění.');
        }

        return $handler->handle($request);
    }
}
