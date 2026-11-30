<?php

declare(strict_types=1);

namespace Bakery\Pickup;

use Bakery\Catalog\ProductService;
use Bakery\Catalog\Stock;
use Bakery\Delivery\DeliveryRepository;
use Bakery\Delivery\DeliveryRules;
use Bakery\Reservations\Cart;
use Bakery\Reservations\CartCheck;
use Bakery\Reservations\StockGuard;
use Bakery\Support\Clock;
use Bakery\Support\Database;
use Bakery\Support\Settings;

/** Read side of the customer website: settings, bookable days, windows, cart check. */
final class ShopService
{
    public function __construct(
        private readonly \PDO $pdo,
        private readonly Clock $clock,
        private readonly Settings $settings,
        private readonly PickupCalendar $calendar,
        private readonly Stock $stock,
        private readonly StockGuard $guard,
    ) {}

    /** @return array<string, mixed> */
    public function settings(): array
    {
        $shop = $this->settings->shop();
        $rules = $this->calendar->rules();
        $hours = Database::all($this->pdo, 'SELECT weekday, open_time, close_time FROM opening_hours ORDER BY weekday');

        return [
            'shop' => $shop + ['phoneHref' => 'tel:' . preg_replace('/[^0-9+]/', '', $shop['phone'])],
            'openingHours' => array_map(static fn(array $h): array => [
                'weekday' => (int) $h['weekday'], 'open' => substr((string) $h['open_time'], 0, 5), 'close' => substr((string) $h['close_time'], 0, 5),
            ], $hours),
            'ordering' => ['cutoffTime' => $rules->cutoffTime, 'cutoffDaysBefore' => 1, 'daysAhead' => $rules->daysAhead],
            'selfCancel' => [
                'enabled' => $rules->selfCancelEnabled,
                'rule' => ['daysBefore' => $rules->selfCancelDaysBefore, 'time' => $rules->selfCancelTime],
                'largeRule' => ['daysBefore' => $rules->largeSelfCancelDaysBefore, 'time' => $rules->largeSelfCancelTime],
                'largeOrder' => ['minQty' => $rules->largeOrderMinQty, 'minTotalCzk' => $rules->largeOrderMinTotalCzk],
            ],
            'delivery' => $this->deliveryBlock(),
            'now' => $this->clock->local()->format(DATE_ATOM),
        ];
    }

    /**
     * The `delivery` block of /public/settings (no area list; `areaCount` tells whether there is one).
     *
     * @return array<string, mixed>
     */
    private function deliveryBlock(): array
    {
        $repo = new DeliveryRepository($this->pdo);

        return DeliveryRules::fromSettings($this->settings)->publicArray($this->calendar->today(), $repo->deliversOn($this->calendar), $repo->areaCount());
    }

    /** @return array{days: list<array<string, mixed>>, firstBookable: string|null} */
    public function days(): array
    {
        $out = [];
        $first = null;
        foreach ($this->calendar->horizon() as $date) {
            $state = $this->calendar->openState($date);
            $bookable = $this->calendar->isBookable($date);
            $windows = $state['open'] ? $this->calendar->windows($date) : [];
            $free = array_sum(array_column($windows, 'free'));
            $soldOut = false;
            $stockOut = false;
            if ($state['open']) {
                $stock = array_filter($this->stock->forDay($date), static fn(array $p): bool => $p['visibleOnWeb'] && $p['baked']);
                $stockOut = array_filter($stock, static fn(array $p): bool => $p['remaining'] === null || $p['remaining'] > 0) === [];
                $soldOut = $free === 0 || $stockOut;
            }
            if ($bookable && !$soldOut && $first === null) {
                $first = $date->format('Y-m-d');
            }
            $out[] = [
                'date' => $date->format('Y-m-d'),
                'weekday' => (int) $date->format('N'),
                'open' => $state['open'],
                'closedReason' => $state['reason'],
                'note' => $state['note'],
                'bookable' => $bookable,
                'soldOut' => $soldOut,
                // Nothing left to sell (pickup windows aside): the delivery calendar's «vyprodáno».
                'stockOut' => $stockOut,
                'orderDeadline' => $this->calendar->orderDeadline($date)->format(DATE_ATOM),
                'cancelUntil' => $state['open'] && $windows !== []
                    ? $this->calendar->cancelUntil($date, $windows[0]['start'], 0, 0)?->setTimezone(PickupCalendar::tz())->format(DATE_ATOM)
                    : null,
            ];
        }

        return ['days' => $out, 'firstBookable' => $first];
    }

    /** @return array<string, mixed> */
    public function windows(\DateTimeImmutable $date, ?int $excludeReservationId = null): array
    {
        $windows = $this->calendar->windows($date, $excludeReservationId);
        $allFull = $windows === [] || array_sum(array_column($windows, 'free')) === 0;
        $next = null;
        if ($allFull) {
            foreach ($this->calendar->horizon() as $day) {
                if ($day > $date && $this->calendar->isBookable($day) && array_sum(array_column($this->calendar->windows($day), 'free')) > 0) {
                    $next = $day->format('Y-m-d');
                    break;
                }
            }
        }

        return [
            'date' => $date->format('Y-m-d'),
            'bookable' => $this->calendar->isBookable($date),
            'windows' => array_map(static fn(array $w): array => $w + ['state' => $w['free'] === 0 ? 'full' : 'free'], $windows),
            'allFull' => $allFull,
            'nextFreeDay' => $next,
        ];
    }

    /**
     * POST /public/cart/validate: re-check quantities for a day (day change, before submit).
     *
     * With `$excludeReservationId` (a customer editing an order) that order's own pieces and
     * window place count as free, and `$keepProductIds` (its items) stay allowed even when
     * hidden on the web since (same rules as the edit itself).
     *
     * @param array<string, mixed> $body
     * @param list<int> $keepProductIds
     * @return array<string, mixed>
     */
    public function validateCart(array $body, ?int $excludeReservationId = null, array $keepProductIds = []): array
    {
        $date = PickupCalendar::parseDate($body['date'] ?? null);
        $items = Cart::parse($body['items'] ?? [], true);
        $windowId = is_int($body['windowId'] ?? null) ? $body['windowId'] : null;
        $check = $this->guard->check($date, $items, $windowId, $keepProductIds === [], $excludeReservationId);
        if ($keepProductIds !== []) {
            $check = $this->onlyWebOrKept($check, $keepProductIds);
        }
        $windows = $this->calendar->windows($date);
        $start = $check->window['start'] ?? ($windows[0]['start'] ?? null);
        $rules = $this->calendar->rules();
        $cancelUntil = $start === null ? null : $this->calendar->cancelUntil($date, $start, $check->pieces(), $check->totalCzk());

        return [
            'date' => $date->format('Y-m-d'),
            'bookable' => $this->calendar->isBookable($date),
            'cart' => $check->toArray(),
            'windowKnown' => $check->windowKnown(),
            'large' => $rules->isLarge($check->pieces(), $check->totalCzk()),
            'cancelUntil' => $cancelUntil?->setTimezone(PickupCalendar::tz())->format(DATE_ATOM),
            'selfCancelEnabled' => $rules->selfCancelEnabled,
        ];
    }
    /** @param list<int> $keepProductIds */
    private function onlyWebOrKept(CartCheck $check, array $keepProductIds): CartCheck
    {
        $ids = array_column($check->lines, 'productId');
        $rows = $ids === [] ? [] : Database::all(
            $this->pdo,
            'SELECT p.id FROM products p WHERE p.id IN (' . Database::placeholders($ids) . ') AND ' . ProductService::ON_WEB,
            $ids,
        );
        $onWeb = array_map('intval', array_column($rows, 'id'));
        $lines = array_map(static fn(array $l): array => in_array($l['productId'], $keepProductIds, true) || in_array($l['productId'], $onWeb, true)
            ? $l
            : ['qty' => 0, 'remaining' => 0, 'issue' => 'unavailable'] + $l, $check->lines);

        return new CartCheck($lines, $check->windowId, $check->window);
    }
}
