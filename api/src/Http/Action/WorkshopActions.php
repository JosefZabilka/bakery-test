<?php

declare(strict_types=1);

namespace Bakery\Http\Action;

use Bakery\Http\ApiError;
use Bakery\Http\Cookies;
use Bakery\Http\Json;
use Bakery\Pickup\PickupCalendar;
use Bakery\Production\ProgressActor;
use Bakery\Services;
use Bakery\Support\Tokens;
use Bakery\Workshop\WorkshopAuthService;
use Bakery\Workshop\WorkshopSession;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;

/**
 * Workshop app (/dilna, phase 5): PIN sign-in of the shared device, today's orders, ticks.
 * Every route except the PIN and the session check needs the device session (route middleware).
 */
final class WorkshopActions
{
    private const FILTERS = ['all', 'in_production', 'waiting', 'done'];
    /** The device sees today and the next days only (the list's day tabs), plus yesterday. */
    private const DAYS_BACK = 1;
    private const DAYS_AHEAD = 7;

    public function __construct(private readonly Services $services) {}

    public function signIn(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $csrf = Tokens::random();
        $result = $this->services->workshopAuth()->signIn(Json::body($request)['pin'] ?? null, $csrf, Json::ip($request), $request->getHeaderLine('User-Agent'));
        $cookies = $this->services->cookies();
        $response = $cookies->set($response, Cookies::WORKSHOP, $result['token'], WorkshopAuthService::SESSION_SECONDS, true, 'Lax');
        $response = $cookies->set($response, Cookies::CSRF, $csrf, WorkshopAuthService::SESSION_SECONDS, false, 'Strict');

        return Json::respond($response->withHeader('X-CSRF-Rotated', '1'), [
            'device' => $result['session']->toArray(),
            'bakers' => $this->services->workshop()->bakers(),
            'csrfToken' => $csrf,
            'expiresAt' => $result['expiresAt']->format(DATE_ATOM),
        ]);
    }

    /**
     * GET /workshop/auth/session: always 200 (no console error for a signed-out device):
     * {device|null, pin: {set, lockedUntil, retryAfterSeconds}, csrfToken?}.
     */
    public function session(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $auth = $this->services->workshopAuth();
        $token = $request->getCookieParams()[Cookies::WORKSHOP] ?? '';
        $session = $auth->find(is_string($token) ? $token : '');
        $body = ['device' => $session?->toArray(), 'pin' => $auth->pinState()];
        if ($session !== null) {
            $csrf = (string) $request->getAttribute('csrf');
            if (!hash_equals($session->csrfHash, Tokens::hash($csrf))) {
                // The token cookie was lost (e.g. the browser was restarted): bind a new one.
                $csrf = Tokens::random();
                $auth->rebindCsrf($session->sessionId, $csrf);
                $response = $this->services->cookies()->set($response, Cookies::CSRF, $csrf, WorkshopAuthService::SESSION_SECONDS, false, 'Strict')
                    ->withHeader('X-CSRF-Rotated', '1');
            }
            $body['csrfToken'] = $csrf;
        }

        return Json::respond($response, $body);
    }

    public function signOut(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $this->services->workshopAuth()->signOut($this->device($request), Json::ip($request));

        return $this->services->cookies()->clear($response, Cookies::WORKSHOP, true)->withStatus(204);
    }

    public function bakers(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, ['bakers' => $this->services->workshop()->bakers()]);
    }

    /** GET /workshop/orders?date=&filter=all|in_production|waiting|done */
    public function orders(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $query = $request->getQueryParams();
        $filter = $query['filter'] ?? 'all';
        if (!is_string($filter) || !in_array($filter, self::FILTERS, true)) {
            throw ApiError::validation(['filter' => 'Filtr je all, in_production, waiting nebo done.']);
        }

        return Json::respond($response, $this->services->production()->workshopOrders($this->date($query['date'] ?? null), $filter));
    }

    /** @param array<string, string> $args */
    public function order(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $order = $this->services->production()->workshopOrder((int) $args['id']);
        $this->date($order['pickupDate'] ?? null, true);

        return Json::respond($response, ['order' => $order]);
    }

    /** POST /workshop/ticks {events: [...]} → {results: [...]} (always 200; outcome per event). */
    public function ticks(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $actor = ProgressActor::device($this->device($request)->deviceId, Json::ip($request));
        $results = $this->services->progress()->applyBatch(Json::body($request), $actor);

        return Json::respond($response, ['results' => $results, 'serverTime' => $this->services->clock->local()->format(DATE_ATOM)]);
    }

    /** @param array<string, string> $args */
    public function partAction(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $actor = ProgressActor::device($this->device($request)->deviceId, Json::ip($request));

        return Json::respond($response, $this->services->progress()->partAction((int) $args['id'], $args['action'], Json::body($request), $actor));
    }

    private function device(ServerRequestInterface $request): WorkshopSession
    {
        $session = $request->getAttribute('workshop');
        if (!$session instanceof WorkshopSession) {
            throw new ApiError(401, 'unauthenticated', 'Přihlaste tablet PINem.');
        }

        return $session;
    }

    /** Today by default; the device may look one day back and a week ahead. */
    private function date(mixed $value, bool $notFound = false): \DateTimeImmutable
    {
        $today = $this->services->calendar()->today();
        $date = $value === null || $value === '' ? $today : PickupCalendar::parseDate($value);
        if ($date < $today->modify('-' . self::DAYS_BACK . ' days') || $date > $today->modify('+' . self::DAYS_AHEAD . ' days')) {
            throw $notFound
                ? new ApiError(404, 'not_found', 'Objednávka nenalezena nebo je zrušená.')
                : ApiError::validation(['date' => 'Dílna vidí včerejšek až týden dopředu.']);
        }

        return $date;
    }
}
