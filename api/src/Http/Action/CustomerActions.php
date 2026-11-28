<?php

declare(strict_types=1);

namespace Bakery\Http\Action;

use Bakery\Account\CustomerSession;
use Bakery\Account\CustomerSessionStore;
use Bakery\Http\Cookies;
use Bakery\Http\Json;
use Bakery\Services;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;

/** Customer accounts: /api/v1/auth/… and the profile /api/v1/me… (phase 3). */
final class CustomerActions
{
    public function __construct(private readonly Services $services) {}

    public function register(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $result = $this->services->customerAuth()->register(Json::body($request), Json::ip($request), $request->getHeaderLine('User-Agent'));

        return $this->signedIn($response, $result, 201);
    }

    public function login(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $body = Json::body($request);
        $result = $this->services->customerAuth()->login(
            Json::string($body, 'email', 190),
            is_string($body['password'] ?? null) ? $body['password'] : '',
            Json::ip($request),
            $request->getHeaderLine('User-Agent'),
        );

        return $this->signedIn($response, $result, 200);
    }

    public function logout(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $this->services->customerAuth()->logout(self::customer($request));

        return $this->services->cookies()->clear($response, Cookies::CUSTOMER_SESSION, true)->withStatus(204);
    }

    public function verifyEmail(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, $this->services->customerAuth()->verifyEmail(Json::string(Json::body($request), 'token', 200)));
    }

    public function resendVerification(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $token = $request->getCookieParams()[Cookies::CUSTOMER_SESSION] ?? '';
        $session = $this->services->customerSessions()->find(is_string($token) ? $token : '');
        $body = $session === null ? Json::body($request) : [];
        $this->services->customerAuth()->resendVerification($session, Json::string($body, 'email', 190), Json::ip($request));

        return Json::respond($response, ['ok' => true, 'resendAfter' => 60], 202);
    }

    public function forgotPassword(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $this->services->customerAuth()->forgotPassword(Json::string(Json::body($request), 'email', 190), Json::ip($request));

        return Json::respond($response, ['ok' => true, 'resendAfter' => 60], 202);
    }

    public function resetPassword(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $body = Json::body($request);
        $result = $this->services->customerAuth()->resetPassword(
            Json::string($body, 'token', 200),
            is_string($body['password'] ?? null) ? $body['password'] : '',
            Json::ip($request),
            $request->getHeaderLine('User-Agent'),
        );

        return $this->signedIn($response, $result, 200);
    }

    public function me(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, ['customer' => $this->services->account()->profile(self::customer($request))]);
    }

    /**
     * GET /auth/session: who is signed in on this device, `customer: null` when nobody (200 either way,
     * so the website's session check on every page doesn't log a 401 for each visitor).
     */
    public function session(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $token = $request->getCookieParams()[Cookies::CUSTOMER_SESSION] ?? '';
        $session = $this->services->customerSessions()->find(is_string($token) ? $token : '');

        return Json::respond($response->withHeader('Cache-Control', 'no-store'), ['customer' => $session === null ? null : $this->services->account()->profile($session)]);
    }

    public function updateMe(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $profile = $this->services->account()->updateProfile(self::customer($request), Json::body($request), Json::ip($request));

        return Json::respond($response, ['customer' => $profile]);
    }

    public function reservations(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, $this->services->account()->reservations(self::customer($request), $request->getQueryParams()));
    }

    /** @param array<string, string> $args */
    public function reservation(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        return Json::respond($response, ['reservation' => $this->services->account()->reservation(self::customer($request), (int) $args['number'])]);
    }

    /** @param array<string, string> $args */
    public function updateReservation(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $result = $this->services->reservations()->updateByCustomer((int) $args['number'], self::customer($request), Json::body($request), Json::ip($request));

        return Json::respond($response, [
            'reservation' => $this->services->account()->view($result['row'], $result['items']),
            'changed' => $result['changed'],
        ]);
    }

    /** @param array<string, string> $args */
    public function cancel(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $account = $this->services->account();
        $repo = $this->services->reservationRepository();
        $result = $this->services->reservationCancel()->cancelByAccount(
            (int) $args['number'],
            self::customer($request),
            Json::ip($request),
            static fn(array $row, array $items): array => $account->view($row, $items),
        );
        $id = (int) $result['row']['id'];

        return Json::respond($response, [
            'reservation' => $account->view($result['row'], $repo->items([$id])[$id]),
            'alreadyCancelled' => $result['alreadyCancelled'],
        ]);
    }

    /** @param array<string, string> $args */
    public function reorder(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $body = $request->getParsedBody();

        return Json::respond($response, $this->services->account()->reorder(self::customer($request), (int) $args['number'], is_array($body) ? $body : []));
    }

    /** @param array<string, string> $args */
    public function validateEdit(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        return Json::respond($response, $this->services->account()->validateEdit(self::customer($request), (int) $args['number'], Json::body($request)));
    }

    public function favourites(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, $this->services->account()->favourites(self::customer($request), $request->getQueryParams()['limit'] ?? null));
    }

    /** @param array{token: string, expiresAt: \DateTimeImmutable, accountId: int} $result */
    private function signedIn(ResponseInterface $response, array $result, int $status): ResponseInterface
    {
        $response = $this->services->cookies()->set($response, Cookies::CUSTOMER_SESSION, $result['token'], CustomerSessionStore::LIFETIME_SECONDS, true, 'Lax');
        $session = $this->services->customerSessions()->find($result['token']);
        \assert($session !== null);

        return Json::respond($response, [
            'customer' => $this->services->account()->profile($session),
            'expiresAt' => $result['expiresAt']->format(DATE_ATOM),
        ], $status);
    }

    private static function customer(ServerRequestInterface $request): CustomerSession
    {
        $customer = $request->getAttribute('customer');
        \assert($customer instanceof CustomerSession);

        return $customer;
    }
}
