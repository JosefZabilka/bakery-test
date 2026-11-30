<?php

declare(strict_types=1);

namespace Bakery\Http\Action;

use Bakery\Auth\StaffSession;
use Bakery\Http\ApiError;
use Bakery\Http\Json;
use Bakery\Pickup\PickupCalendar;
use Bakery\Reservations\Customers;
use Bakery\Reservations\ReservationRepository;
use Bakery\Services;
use Bakery\StoreSales\StoreSaleService;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Message\UploadedFileInterface;

/** Admin endpoints of phase 1 (/api/v1/admin/…). Permission checks sit on the route groups. */
final class AdminActions
{
    private const STATUSES = ['new', 'confirmed', 'in_production', 'ready', 'picked_up', 'cancelled', 'no_show', 'sold'];

    public function __construct(private readonly Services $services) {}

    // Rezervace ---------------------------------------------------------------

    public function reservations(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $query = $request->getQueryParams();
        if (isset($query['customer_id'])) {
            // "Zobrazit všechny" from the customer detail (K08): every order of the customer.
            if (!is_string($query['customer_id']) || !ctype_digit($query['customer_id'])) {
                throw ApiError::validation(['customer_id' => 'Neplatný zákazník.']);
            }

            return Json::respond($response, $this->withProduction($this->services->reservationRepository()->forCustomer((int) $query['customer_id'])) + ['windows' => null]);
        }
        $from = isset($query['date']) ? PickupCalendar::parseDate($query['date']) : $this->services->calendar()->today();
        $range = $query['range'] ?? 'day';
        if (!in_array($range, ['day', 'week'], true)) {
            throw ApiError::validation(['range' => 'Rozsah je day nebo week.']);
        }
        $status = $query['status'] ?? null;
        if ($status !== null && !in_array($status, self::STATUSES, true)) {
            throw ApiError::validation(['status' => 'Neznámý stav.']);
        }
        $q = is_string($query['q'] ?? null) ? mb_substr(trim($query['q']), 0, 100) : '';
        $to = $range === 'week' ? $from->modify('+6 days') : $from;
        $result = $this->withProduction($this->services->reservationRepository()->search($from, $to, $q, $status));
        $result['windows'] = $range === 'day' ? $this->services->calendar()->windows($from) : null;

        return Json::respond($response, $result);
    }

    /** @param array<string, string> $args */
    public function reservation(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        return Json::respond($response, ['reservation' => $this->detail((int) $args['id'])]);
    }

    public function createReservation(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $key = $request->getHeaderLine('Idempotency-Key');
        $result = $this->services->reservations()->create(Json::body($request), $this->staff($request), Json::ip($request), $key === '' ? null : $key);

        return Json::respond($response, $result['body'], $result['status']);
    }

    /** @param array<string, string> $args */
    public function updateReservation(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $this->assertNotStoreSale((int) $args['id']);
        $this->services->reservations()->update((int) $args['id'], Json::body($request), $this->staff($request), Json::ip($request));

        return Json::respond($response, ['reservation' => $this->detail((int) $args['id'])]);
    }

    /** @param array<string, string> $args */
    public function reservationAction(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $id = (int) $args['id'];
        $this->assertNotStoreSale($id);
        $staff = $this->staff($request);
        $ip = Json::ip($request);
        $status = $this->services->reservationStatus();
        match ($args['action']) {
            'confirm' => $status->confirm($id, $staff, $ip),
            'hand-over' => $status->handOver($id, $staff, $ip),
            'restore' => $status->restore($id, $staff, $ip),
            'undo' => $status->undo($id, $staff, $ip),
            'ready' => $status->markReady($id, $staff, $ip),
            'no-show' => $status->noShow($id, $staff, $ip),
            'cancel' => $this->services->reservationCancel()->cancelByStaff($id, $staff, $this->reason($request), $ip),
            default => throw new ApiError(404, 'not_found', 'Nenalezeno.'),
        };

        return Json::respond($response, ['reservation' => $this->detail($id)]);
    }

    public function customerLookup(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $query = $request->getQueryParams();
        $email = is_string($query['email'] ?? null) && trim($query['email']) !== '' ? mb_strtolower(trim($query['email'])) : null;
        $phone = is_string($query['phone'] ?? null) && trim($query['phone']) !== '' ? Customers::normalizePhone($query['phone']) : null;

        return Json::respond($response, ['customers' => $this->services->customers()->lookup($email, $phone)]);
    }

    // Prodej na prodejně ------------------------------------------------------

    public function storeSales(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, $this->services->storeSales()->overview());
    }

    /** @param array<string, string> $args */
    public function storeSale(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        return Json::respond($response, ['sale' => $this->services->storeSales()->get((int) $args['id'])]);
    }

    public function createStoreSale(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $key = $request->getHeaderLine('Idempotency-Key');
        $result = $this->services->storeSales()->create(Json::body($request), $this->staff($request), Json::ip($request), $key === '' ? null : $key);

        return Json::respond($response, $result['body'], $result['status']);
    }

    /** @param array<string, string> $args */
    public function updateStoreSale(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        return Json::respond($response, $this->services->storeSales()->update((int) $args['id'], Json::body($request), $this->staff($request), Json::ip($request)));
    }

    /** @param array<string, string> $args */
    public function voidStoreSale(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        return Json::respond($response, $this->services->storeSales()->void((int) $args['id'], $this->staff($request), Json::ip($request)));
    }

    // Výroba ----------------------------------------------------------------

    public function production(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $query = $request->getQueryParams();
        $date = isset($query['date']) ? PickupCalendar::parseDate($query['date']) : $this->services->calendar()->today()->modify('+1 day');

        return Json::respond($response, $this->services->production()->day($date));
    }

    /** @param array<string, string> $args */
    public function saveEstimates(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $date = PickupCalendar::parseDate($args['date']);

        return Json::respond($response, $this->services->production()->saveEstimates($date, Json::body($request), $this->staff($request), Json::ip($request)));
    }

    /** @param array<string, string> $args */
    public function estimateBaked(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $date = PickupCalendar::parseDate($args['date']);

        return Json::respond($response, $this->services->production()->setEstimateBaked($date, (int) $args['productId'], Json::body($request), $this->staff($request), Json::ip($request)));
    }

    // Produkty --------------------------------------------------------------

    public function products(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $query = $request->getQueryParams();

        return Json::respond($response, $this->services->products()->list(
            is_string($query['category'] ?? null) ? $query['category'] : null,
            is_string($query['q'] ?? null) ? mb_substr(trim($query['q']), 0, 100) : '',
            ($query['deleted'] ?? '') === '1',
            $this->optionalDate($query['date'] ?? null),
        ));
    }

    /** @param array<string, string> $args */
    public function product(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        return Json::respond($response, ['product' => $this->services->products()->get((int) $args['id'], $this->optionalDate($request->getQueryParams()['date'] ?? null))]);
    }

    public function createProduct(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, ['product' => $this->services->products()->create(Json::body($request), $this->staff($request), Json::ip($request))], 201);
    }

    /** @param array<string, string> $args */
    public function updateProduct(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        return Json::respond($response, ['product' => $this->services->products()->update((int) $args['id'], Json::body($request), $this->staff($request), Json::ip($request))]);
    }

    /** @param array<string, string> $args */
    public function deleteProduct(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        return Json::respond($response, ['product' => $this->services->products()->delete((int) $args['id'], $this->staff($request), Json::ip($request))]);
    }

    /** @param array<string, string> $args */
    public function restoreProduct(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        return Json::respond($response, ['product' => $this->services->products()->restore((int) $args['id'], $this->staff($request), Json::ip($request))]);
    }

    /** @param array<string, string> $args */
    public function productPhoto(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $product = $this->withUploadedPhoto($request, fn(string $tmp, int $size, ?array $crop): array => $this->services->products()->uploadPhoto(
            (int) $args['id'],
            $tmp,
            $size,
            $crop,
            $this->staff($request),
            Json::ip($request),
        ));

        return Json::respond($response, ['product' => $product]);
    }

    public function categories(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, ['categories' => $this->services->catalog()->adminCategories()]);
    }

    /** @param array<string, string> $args */
    public function category(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        return Json::respond($response, ['category' => $this->services->catalog()->adminCategory((int) $args['id'])]);
    }

    /** @param array<string, string> $args */
    public function updateCategory(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $category = $this->services->catalog()->updateCategory((int) $args['id'], Json::body($request), $this->staff($request), Json::ip($request));

        return Json::respond($response, ['category' => $category]);
    }

    public function createCategory(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, ['category' => $this->services->categories()->create(Json::body($request), $this->staff($request), Json::ip($request))], 201);
    }

    public function reorderCategories(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, ['categories' => $this->services->categories()->reorder(Json::body($request), $this->staff($request), Json::ip($request))]);
    }

    /** @param array<string, string> $args */
    public function renameCategory(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        return Json::respond($response, ['category' => $this->services->categories()->rename((int) $args['id'], Json::body($request), $this->staff($request), Json::ip($request))]);
    }

    /** @param array<string, string> $args */
    public function archiveCategory(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $categories = $this->services->categories();
        $category = $args['action'] === 'archive'
            ? $categories->archive((int) $args['id'], $this->staff($request), Json::ip($request))
            : $categories->restore((int) $args['id'], $this->staff($request), Json::ip($request));

        return Json::respond($response, ['category' => $category]);
    }

    /** @param array<string, string> $args */
    public function deleteCategory(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        // The body is optional (an empty category needs none).
        $body = $request->getParsedBody();

        return Json::respond($response, $this->services->categories()->delete((int) $args['id'], is_array($body) ? $body : [], $this->staff($request), Json::ip($request)));
    }

    /** @param array<string, string> $args */
    public function categoryPhoto(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $category = $this->withUploadedPhoto($request, fn(string $tmp, int $size, ?array $crop): array => $this->services->catalog()->uploadCategoryPhoto(
            (int) $args['id'],
            $tmp,
            $size,
            $crop,
            $this->staff($request),
            Json::ip($request),
        ));

        return Json::respond($response, ['category' => $category]);
    }

    /**
     * Multipart `photo` (+ optional `crop` JSON) moved to a temp file for $handle, removed after.
     *
     * @param callable(string, int, array{x: int, y: int, width: int, height: int}|null): array<string, mixed> $handle
     * @return array<string, mixed>
     */
    private function withUploadedPhoto(ServerRequestInterface $request, callable $handle): array
    {
        $file = $request->getUploadedFiles()['photo'] ?? null;
        if (!$file instanceof UploadedFileInterface || $file->getError() !== UPLOAD_ERR_OK) {
            $tooBig = $file instanceof UploadedFileInterface && in_array($file->getError(), [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true);
            throw ApiError::validation(['photo' => $tooBig ? 'Fotka může mít nejvýš 10 MB.' : 'Vyberte fotku k nahrání.']);
        }
        $body = $request->getParsedBody();
        $crop = null;
        if (is_array($body) && isset($body['crop'])) {
            $raw = is_string($body['crop']) ? json_decode($body['crop'], true) : $body['crop'];
            $keys = ['x', 'y', 'width', 'height'];
            if (!is_array($raw) || array_diff($keys, array_keys($raw)) !== [] || array_filter($keys, static fn(string $k): bool => !is_numeric($raw[$k])) !== []) {
                throw ApiError::validation(['crop' => 'Neplatný výřez.']);
            }
            $crop = ['x' => (int) $raw['x'], 'y' => (int) $raw['y'], 'width' => (int) $raw['width'], 'height' => (int) $raw['height']];
        }
        $tmp = tempnam(sys_get_temp_dir(), 'photo');
        if ($tmp === false) {
            throw new \RuntimeException('No temp file');
        }
        try {
            $file->moveTo($tmp);

            return $handle($tmp, (int) $file->getSize(), $crop);
        } finally {
            if (is_file($tmp)) {
                unlink($tmp);
            }
        }
    }

    /** @param array<string, string> $args */
    public function productDayLimit(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $date = PickupCalendar::parseDate($args['date']);

        return Json::respond($response, ['limit' => $this->services->products()->setDayLimit((int) $args['id'], $date, Json::body($request), $this->staff($request), Json::ip($request))]);
    }

    // Časy vyzvednutí ----------------------------------------------------------

    public function pickupSettings(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, $this->services->pickupSettings()->get());
    }

    public function savePickupSettings(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, $this->services->pickupSettings()->put(Json::body($request), $this->staff($request), Json::ip($request)));
    }

    public function closedDays(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, ['closedDays' => $this->services->pickupSettings()->closedDays()]);
    }

    public function addClosedDay(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, ['closedDay' => $this->services->pickupSettings()->addClosedDay(Json::body($request), $this->staff($request), Json::ip($request))], 201);
    }

    /** @param array<string, string> $args */
    public function removeClosedDay(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $this->services->pickupSettings()->removeClosedDay(PickupCalendar::parseDate($args['date']), $this->staff($request), Json::ip($request));

        return $response->withStatus(204);
    }

    // ----------------------------------------------------------------------

    /** @return array<string, mixed> */
    /** @return array<string, mixed> the detail view (also the answer of the delivery steps) */
    public function detailFor(int $id): array
    {
        return $this->detail($id);
    }

    /** @return array<string, mixed> */
    private function detail(int $id): array
    {
        $repo = $this->services->reservationRepository();
        $row = $repo->get($id);
        $view = ReservationRepository::adminView($row, $repo->items([$id])[$id]);
        $view['history'] = $repo->history($id);
        $rules = $this->services->calendar()->rules();
        $view['cancelState'] = ReservationRepository::cancelState($row, $rules->selfCancelEnabled, $this->services->clock);
        $view['production'] = $this->services->productionRepository()->orderProduction($row, $rules);
        $view['large'] = $view['production']['large'];
        // D06 Žádost o doručení (also kept after «jen osobně», with status declined).
        $view['delivery'] = $this->services->delivery()->adminBlock($row);
        $view['createdBy'] = $row['created_by'] === null ? null : (StoreSaleService::staffNames($this->services->pdo(), [(int) $row['created_by']])[(int) $row['created_by']] ?? null);

        return $view;
    }

    /** A walk-in sale has its own edit and void (/admin/store-sales); reservation steps don't apply. */
    private function assertNotStoreSale(int $id): void
    {
        if ($this->services->reservationRepository()->get($id)['channel'] === 'store') {
            throw new ApiError(409, 'store_sale', 'Prodej na prodejně upravíte nebo stornujete v jeho menu.');
        }
    }

    /**
     * List rows get the «Velká» flag and the production progress (one query for all rows).
     *
     * @param array<string, mixed> $result
     * @return array<string, mixed>
     */
    private function withProduction(array $result): array
    {
        $rules = $this->services->calendar()->rules();
        $ids = array_values(array_map(static fn(array $r): int => $r['id'], $result['reservations']));
        $progress = $this->services->productionRepository()->progressFor($ids);
        $parts = $this->services->productionRepository()->partsSummary($ids);
        $delivery = $this->services->delivery()->tags($ids);
        // «zapsala Marie D.» on walk-in sales (X07).
        $staff = StoreSaleService::staffNames($this->services->pdo(), array_map(static fn(array $r): ?int => $r['channel'] === 'store' ? $r['createdById'] : null, $result['reservations']));
        $result['reservations'] = array_map(static fn(array $r): array => $r + [
            'createdBy' => $r['channel'] === 'store' && $r['createdById'] !== null ? ($staff[$r['createdById']] ?? null) : null,
            'large' => $r['channel'] !== 'store' && $rules->isLarge($r['pieces'], $r['totalCzk']),
            'progress' => $progress[$r['id']],
            // «části 1/3» in the list; null = not split into parts.
            'parts' => $parts[$r['id']] ?? null,
            // Delivery tag (Doručení: čeká / přijaté / na cestě / doručeno); null for pickup orders.
            'delivery' => $r['fulfilment'] === 'delivery' ? ($delivery[$r['id']] ?? null) : null,
        ], $result['reservations']);

        return $result;
    }

    private function optionalDate(mixed $value): ?\DateTimeImmutable
    {
        if ($value === null || $value === '') {
            return null;
        }
        return PickupCalendar::parseDate($value);
    }

    private function staff(ServerRequestInterface $request): StaffSession
    {
        $staff = $request->getAttribute('staff');
        if (!$staff instanceof StaffSession) {
            throw new ApiError(401, 'unauthenticated', 'Přihlaste se prosím znovu.');
        }

        return $staff;
    }

    private function reason(ServerRequestInterface $request): ?string
    {
        $body = $request->getParsedBody();
        $reason = is_array($body) ? ($body['reason'] ?? null) : null;
        if ($reason !== null && (!is_string($reason) || mb_strlen($reason) > 300)) {
            throw ApiError::validation(['reason' => 'Důvod může mít nejvýš 300 znaků.']);
        }

        return is_string($reason) && trim($reason) !== '' ? trim($reason) : null;
    }
}
