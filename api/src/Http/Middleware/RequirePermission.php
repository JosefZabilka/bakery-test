<?php

declare(strict_types=1);

namespace Bakery\Http\Middleware;

use Bakery\Auth\StaffSession;
use Bakery\Http\ApiError;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\MiddlewareInterface;
use Psr\Http\Server\RequestHandlerInterface;

/** Route-level permission check (role → permission map); several permissions = any of them. Add after StaffAuthMiddleware. */
final class RequirePermission implements MiddlewareInterface
{
    /** @var list<string> */
    private readonly array $permissions;

    public function __construct(string $permission, string ...$orPermissions)
    {
        $this->permissions = [$permission, ...array_values($orPermissions)];
    }

    public function process(ServerRequestInterface $request, RequestHandlerInterface $handler): ResponseInterface
    {
        $staff = $request->getAttribute('staff');
        if (!$staff instanceof StaffSession) {
            throw new ApiError(401, 'unauthenticated', 'Přihlaste se prosím znovu.');
        }
        if (array_filter($this->permissions, static fn(string $p): bool => $staff->can($p)) === []) {
            throw new ApiError(403, 'forbidden', 'K této akci nemáte oprávnění.');
        }

        return $handler->handle($request);
    }
}
