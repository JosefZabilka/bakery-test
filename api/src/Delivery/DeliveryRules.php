<?php

declare(strict_types=1);

namespace Bakery\Delivery;

use Bakery\Pickup\PickupCalendar;
use Bakery\Support\Settings;

/**
 * Delivery rules from the settings keys `delivery_*` (D11–D19). Neutral defaults match the
 * Figma values (1 500 Kč minimum, 99 Kč fee, free from 3 000 Kč, order by 18:00 the day before,
 * delivered within 60 min of the slot's start, reply within 2 h). Where we deliver is the «Kam vozíme»
 * list of PSČ + Obec (T-1176), not a radius: the old `delivery_area_km` setting is ignored.
 *
 * A pause («Doručení dočasně nedostupné») covers every delivery day up to and including
 * `pausedUntil` (null = «Do odvolání»); from the day after, delivery is on again by itself.
 */
final class DeliveryRules
{
    public const MIN_ORDER_MAX = 20000;
    public const FEE_MAX = 2000;
    public const WINDOW_MIN = 15;
    public const WINDOW_MAX = 240;
    public const REPLY_MAX_HOURS = 24;
    public const MESSAGE_MAX = 160;

    /** Settings key → default. */
    public const DEFAULTS = [
        'delivery_enabled' => '0',
        'delivery_min_order_czk' => '1500',
        'delivery_fee_czk' => '99',
        'delivery_free_from_czk' => '3000',
        'delivery_order_days_before' => '1',
        'delivery_order_time' => '18:00',
        'delivery_window_minutes' => '60',
        'delivery_reply_hours' => '2',
        'delivery_cancel_days_before' => '1',
        'delivery_cancel_time' => '12:00',
        'delivery_paused' => '0',
        'delivery_paused_until' => '',
        'delivery_paused_message' => '',
    ];

    public function __construct(
        public readonly bool $enabled,
        public readonly int $minOrderCzk,
        public readonly int $feeCzk,
        public readonly ?int $freeFromCzk,
        public readonly int $orderDaysBefore,
        public readonly string $orderTime,
        public readonly int $windowMinutes,
        public readonly int $replyHours,
        public readonly int $cancelDaysBefore,
        public readonly string $cancelTime,
        public readonly bool $paused,
        public readonly ?string $pausedUntil,
        public readonly string $pausedMessage,
    ) {}

    public static function fromSettings(Settings $s): self
    {
        $get = static fn(string $key): string => $s->get($key, self::DEFAULTS[$key]);
        $int = static fn(string $key): int => is_numeric($get($key)) ? (int) $get($key) : (int) self::DEFAULTS[$key];
        $freeFrom = trim($get('delivery_free_from_czk'));
        $until = trim($get('delivery_paused_until'));

        return new self(
            $get('delivery_enabled') === '1',
            $int('delivery_min_order_czk'),
            $int('delivery_fee_czk'),
            $freeFrom === '' || !is_numeric($freeFrom) ? null : (int) $freeFrom,
            $int('delivery_order_days_before'),
            $get('delivery_order_time'),
            $int('delivery_window_minutes'),
            $int('delivery_reply_hours'),
            $int('delivery_cancel_days_before'),
            $get('delivery_cancel_time'),
            $get('delivery_paused') === '1',
            $until === '' ? null : $until,
            $get('delivery_paused_message'),
        );
    }

    /** The pause covers this delivery day. */
    public function pausedOn(\DateTimeImmutable $date): bool
    {
        return $this->paused && ($this->pausedUntil === null || $date->format('Y-m-d') <= $this->pausedUntil);
    }

    /**
     * First day delivery is on again (null = «Do odvolání» or not paused now). With $deliversOn it is the
     * first real delivery day after «Do kdy» (open, with slots): after Sunday 6. 12. that is Tuesday 8. 12.,
     * not the closed Monday (T-1069 copy fix 11).
     *
     * @param (callable(\DateTimeImmutable): bool)|null $deliversOn
     */
    public function resumesOn(\DateTimeImmutable $today, ?callable $deliversOn = null): ?string
    {
        if (!$this->pausedOn($today) || $this->pausedUntil === null) {
            return null;
        }
        $first = PickupCalendar::parseDate($this->pausedUntil)->modify('+1 day');
        if ($deliversOn !== null) {
            for ($day = $first, $i = 0; $i < 60; $day = $day->modify('+1 day'), $i++) {
                if ($deliversOn($day)) {
                    return $day->format('Y-m-d');
                }
            }
        }

        return $first->format('Y-m-d');
    }

    /** Delivery fee for a goods total (0 from «zdarma od»). */
    public function feeFor(int $totalCzk): int
    {
        return $this->freeFromCzk !== null && $totalCzk >= $this->freeFromCzk ? 0 : $this->feeCzk;
    }

    /** How much is missing to the minimum (0 = reached). */
    public function missingFor(int $totalCzk): int
    {
        return max(0, $this->minOrderCzk - $totalCzk);
    }

    /** Last moment to ask for delivery on $date (exclusive). */
    public function orderDeadline(\DateTimeImmutable $date): \DateTimeImmutable
    {
        return PickupCalendar::at($date, $this->orderDaysBefore, $this->orderTime);
    }

    /** Self-cancel deadline of a delivery order (before the general rules are applied). */
    public function cancelDeadline(\DateTimeImmutable $date): \DateTimeImmutable
    {
        return PickupCalendar::at($date, $this->cancelDaysBefore, $this->cancelTime);
    }

    /** @return array<string, mixed> admin form values */
    public function toArray(): array
    {
        return [
            'enabled' => $this->enabled,
            'minOrderCzk' => $this->minOrderCzk,
            'feeCzk' => $this->feeCzk,
            'freeFromCzk' => $this->freeFromCzk,
            'orderDeadline' => ['daysBefore' => $this->orderDaysBefore, 'time' => $this->orderTime],
            'windowMinutes' => $this->windowMinutes,
            'replyWithinHours' => $this->replyHours,
            'cancelDeadline' => ['daysBefore' => $this->cancelDaysBefore, 'time' => $this->cancelTime],
            'paused' => $this->paused,
            'pausedUntil' => $this->pausedUntil,
            'pausedMessage' => $this->pausedMessage,
        ];
    }

    /**
     * What the website shows (meter, band, step 2, announcement bar).
     *
     * `areaCount` = rows of «Kam vozíme»: with none, the website treats delivery like switched off
     * (no band, no «Doručení od» in the top bar) and shows the option disabled in the cart.
     *
     * @param (callable(\DateTimeImmutable): bool)|null $deliversOn see resumesOn()
     * @return array<string, mixed>
     */
    public function publicArray(\DateTimeImmutable $today, ?callable $deliversOn = null, int $areaCount = 0): array
    {
        $pausedNow = $this->enabled && $this->pausedOn($today);

        return [
            'enabled' => $this->enabled,
            // Can a request be sent at all right now (on, not paused today, somewhere to deliver to)?
            'available' => $this->enabled && !$pausedNow && $areaCount > 0,
            'areaCount' => $areaCount,
            'minOrderCzk' => $this->minOrderCzk,
            'feeCzk' => $this->feeCzk,
            'freeFromCzk' => $this->freeFromCzk,
            'orderDeadline' => ['daysBefore' => $this->orderDaysBefore, 'time' => $this->orderTime],
            'windowMinutes' => $this->windowMinutes,
            'replyWithinHours' => $this->replyHours,
            'cancelDeadline' => ['daysBefore' => $this->cancelDaysBefore, 'time' => $this->cancelTime],
            'paused' => [
                'active' => $pausedNow,
                'until' => $pausedNow ? $this->pausedUntil : null,
                'resumesOn' => $pausedNow ? $this->resumesOn($today, $deliversOn) : null,
                'message' => $pausedNow && $this->pausedMessage !== '' ? $this->pausedMessage : null,
            ],
        ];
    }
}
