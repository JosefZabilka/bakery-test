<?php

declare(strict_types=1);

namespace Bakery\Http\Action;

use Bakery\Http\ApiError;
use Bakery\Http\Cookies;
use Bakery\Http\Json;
use Bakery\Pickup\PickupCalendar;
use Bakery\Reservations\Ics;
use Bakery\Services;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;

/** Public website endpoints (/api/v1/public/…): offer, pickup, guest reservations, signed order link. */
final class ShopActions
{
    public function __construct(private readonly Services $services) {}

    public function settings(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, $this->services->shop()->settings() + ['brand' => $this->services->settingsAdmin()->brand()]);
    }

    public function days(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, $this->services->shop()->days());
    }

    public function products(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $query = $request->getQueryParams();
        $calendar = $this->services->calendar();
        $date = isset($query['date']) ? PickupCalendar::parseDate($query['date']) : null;
        if ($date === null) {
            $first = $this->services->shop()->days()['firstBookable'];
            $date = $first === null ? $calendar->today()->modify('+1 day') : PickupCalendar::parseDate($first);
        }
        $category = is_string($query['category'] ?? null) ? $query['category'] : null;

        return Json::respond($response, [
            'date' => $date->format('Y-m-d'),
            'bookable' => $calendar->isBookable($date),
            'products' => $this->services->products()->offer($date, $category),
        ]);
    }

    /** @param array<string, string> $args */
    public function product(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        return Json::respond($response, $this->services->catalog()->productPage($args['slug'], $this->optionalDate($request)));
    }

    public function categories(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, ['categories' => $this->services->catalog()->categories()]);
    }

    /** @param array<string, string> $args */
    public function category(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        return Json::respond($response, $this->services->catalog()->categoryPage($args['slug'], $this->optionalDate($request)));
    }

    public function search(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, $this->services->catalog()->search($request->getQueryParams()['q'] ?? null, $this->optionalDate($request)));
    }

    public function home(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, $this->services->catalog()->home());
    }

    public function windows(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $date = PickupCalendar::parseDate($request->getQueryParams()['date'] ?? null);

        return Json::respond($response, $this->services->shop()->windows($date));
    }

    public function validateCart(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, $this->services->shop()->validateCart(Json::body($request)));
    }

    public function createReservation(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $key = $request->getHeaderLine('Idempotency-Key');
        $body = Json::body($request);
        $customer = is_array($body['customer'] ?? null) ? $body['customer'] : [];
        $email = is_string($customer['email'] ?? null) ? $customer['email'] : null;
        $token = $request->getCookieParams()[Cookies::CUSTOMER_SESSION] ?? '';
        $session = $this->services->customerSessions()->find(is_string($token) ? $token : '');
        // A blocked or closed account cannot order on the web, not even as a guest with its e-mail.
        if ($this->services->customerAuth()->emailRefused($email)) {
            $phone = $this->services->settings()->shop()['phone'];
            throw new ApiError(403, 'account_blocked', 'Rezervaci přes web teď nemůžeme přijmout. Zavolejte nám prosím' . ($phone === '' ? '.' : ' na ' . $phone . '.'));
        }
        $result = $this->services->reservations()->create($body, null, Json::ip($request), $key === '' ? null : $key, $session?->customerId);

        return Json::respond($response, $result['body'], $result['status']);
    }

    /** @param array<string, string> $args */
    public function reservation(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $cancel = $this->services->reservationCancel();
        $row = $cancel->guestReservation((int) $args['number'], $this->token($request->getQueryParams()['t'] ?? null));
        $id = (int) $row['id'];
        $view = $this->services->reservations()->publicView($row, $this->services->reservationRepository()->items([$id])[$id]);

        return self::private(Json::respond($response, ['reservation' => $view, 'shop' => $this->services->settings()->shop()]));
    }

    /** @param array<string, string> $args */
    public function ics(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $row = $this->services->reservationCancel()->guestReservation((int) $args['number'], $this->token($request->getQueryParams()['t'] ?? null));
        $response->getBody()->write(Ics::event($row, $this->services->settings()->shop(), $this->services->clock->now()));

        return self::private($response
            ->withHeader('Content-Type', 'text/calendar; charset=utf-8')
            ->withHeader('Content-Disposition', 'attachment; filename="rezervace-' . (int) $row['number'] . '.ics"')
            ->withHeader('Cache-Control', 'no-store'));
    }

    /** @param array<string, string> $args */
    public function cancel(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $reservations = $this->services->reservations();
        $repo = $this->services->reservationRepository();
        $result = $this->services->reservationCancel()->cancelByCustomer(
            (int) $args['number'],
            $this->token(Json::body($request)['t'] ?? null),
            Json::ip($request),
            static fn(array $row, array $items): array => $reservations->publicView($row, $items),
        );
        $id = (int) $result['row']['id'];
        $view = $reservations->publicView($result['row'], $repo->items([$id])[$id]);

        return self::private(Json::respond($response, ['reservation' => $view, 'alreadyCancelled' => $result['alreadyCancelled']]));
    }

    private function optionalDate(ServerRequestInterface $request): ?\DateTimeImmutable
    {
        $date = $request->getQueryParams()['date'] ?? null;

        return $date === null || $date === '' ? null : PickupCalendar::parseDate($date);
    }

    private function token(mixed $value): string
    {
        if (!is_string($value) || $value === '' || strlen($value) > 100) {
            throw new ApiError(404, 'invalid_link', 'Odkaz není platný. Zkontrolujte, že jste ho zkopírovali celý.');
        }

        return $value;
    }

    private static function private(ResponseInterface $response): ResponseInterface
    {
        return $response
            ->withHeader('Referrer-Policy', 'no-referrer')
            ->withHeader('X-Robots-Tag', 'noindex, nofollow');
    }
}
