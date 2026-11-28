<?php

declare(strict_types=1);

namespace Bakery\Http\Action;

use Bakery\Auth\SessionStore;
use Bakery\Auth\StaffAuthService;
use Bakery\Auth\StaffSession;
use Bakery\Http\Cookies;
use Bakery\Http\Json;
use Bakery\Support\Tokens;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;

/** POST /admin/auth/login|logout|forgot-password|reset-password, GET /admin/auth/me, GET /csrf */
final class StaffAuthActions
{
    public function __construct(
        private readonly StaffAuthService $auth,
        private readonly SessionStore $sessions,
        private readonly Cookies $cookies,
        private readonly ?\Bakery\Services $services = null,
    ) {}

    public function csrf(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, ['csrfToken' => (string) $request->getAttribute('csrf')]);
    }

    public function login(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $body = Json::body($request);
        $remember = ($body['remember'] ?? false) === true;
        // A fresh CSRF token per session (login fixation).
        $csrf = Tokens::random();
        $result = $this->auth->login(
            Json::string($body, 'email', 190),
            is_string($body['password'] ?? null) ? $body['password'] : '',
            $remember,
            $csrf,
            Json::ip($request),
            $request->getHeaderLine('User-Agent'),
        );

        return $this->signedIn($response, $result['token'], $csrf, $remember, $result['expiresAt']);
    }

    /**
     * POST /admin/invitations/{token}/accept {name, password}: sets the account up and signs in.
     *
     * @param array<string, string> $args
     */
    public function acceptInvitation(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        \assert($this->services !== null);
        $csrf = Tokens::random();
        $result = $this->services->team()->acceptInvitation($args['token'], Json::body($request), $csrf, Json::ip($request), $request->getHeaderLine('User-Agent'));

        return $this->signedIn($response, $result['token'], $csrf, false, $result['expiresAt']);
    }

    private function signedIn(ResponseInterface $response, string $token, string $csrf, bool $remember, \DateTimeImmutable $expiresAt): ResponseInterface
    {
        $session = $this->sessions->find($token);
        $maxAge = $remember ? SessionStore::REMEMBER_SECONDS : null;
        $response = $this->cookies->set($response, Cookies::SESSION, $token, $maxAge, true, 'Lax');
        $response = $this->cookies->set($response, Cookies::CSRF, $csrf, $maxAge, false, 'Strict');

        return Json::respond($response->withHeader('X-CSRF-Rotated', '1'), [
            'user' => $session?->toArray(),
            'csrfToken' => $csrf,
            'expiresAt' => $expiresAt->format(DATE_ATOM),
        ]);
    }

    public function logout(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        /** @var StaffSession $staff */
        $staff = $request->getAttribute('staff');
        $this->auth->logout($staff, Json::ip($request));
        $response = $this->cookies->clear($response, Cookies::SESSION, true);

        return $response->withStatus(204);
    }

    public function me(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        /** @var StaffSession $staff */
        $staff = $request->getAttribute('staff');
        $csrf = (string) $request->getAttribute('csrf');
        if (!hash_equals($staff->csrfHash, Tokens::hash($csrf))) {
            // The token cookie was lost (e.g. browser restart): bind a new one to the session.
            $csrf = Tokens::random();
            $this->sessions->rebindCsrf($staff->sessionId, $csrf);
            $maxAge = $staff->remember ? SessionStore::REMEMBER_SECONDS : null;
            $response = $this->cookies->set($response, Cookies::CSRF, $csrf, $maxAge, false, 'Strict')
                ->withHeader('X-CSRF-Rotated', '1');
        }

        return Json::respond($response, ['user' => $staff->toArray(), 'csrfToken' => $csrf]);
    }

    public function forgotPassword(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $this->auth->forgotPassword(Json::string(Json::body($request), 'email', 190), Json::ip($request));

        return Json::respond($response, ['ok' => true], 202);
    }

    public function resetPassword(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $body = Json::body($request);
        $csrf = Tokens::random();
        $result = $this->auth->resetPassword(
            Json::string($body, 'token', 200),
            is_string($body['password'] ?? null) ? $body['password'] : '',
            $csrf,
            Json::ip($request),
            $request->getHeaderLine('User-Agent'),
        );

        return $this->signedIn($response, $result['token'], $csrf, false, $result['expiresAt']);
    }
}
