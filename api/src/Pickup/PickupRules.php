<?php

declare(strict_types=1);

namespace Bakery\Pickup;

use Bakery\Support\Settings;

/** Order and self-cancel rules from settings (admin F01 "Pravidla objednávek"). */
final class PickupRules
{
    public function __construct(
        public readonly string $cutoffTime,
        public readonly int $daysAhead,
        public readonly bool $selfCancelEnabled,
        public readonly int $selfCancelDaysBefore,
        public readonly string $selfCancelTime,
        public readonly int $largeSelfCancelDaysBefore,
        public readonly string $largeSelfCancelTime,
        public readonly int $largeOrderMinQty,
        public readonly int $largeOrderMinTotalCzk,
    ) {}

    public static function fromSettings(Settings $s): self
    {
        return new self(
            $s->get('order_cutoff', '18:00'),
            $s->int('days_ahead', 7),
            $s->bool('self_cancel_enabled', true),
            $s->int('self_cancel_days_before', 1),
            $s->get('self_cancel_time', '18:00'),
            $s->int('large_self_cancel_days_before', 2),
            $s->get('large_self_cancel_time', '18:00'),
            $s->int('large_order_min_qty', 20),
            $s->int('large_order_min_total_czk', 1500),
        );
    }

    public function isLarge(int $pieces, int $totalCzk): bool
    {
        return $pieces >= $this->largeOrderMinQty || $totalCzk >= $this->largeOrderMinTotalCzk;
    }

    /** @return array<string, mixed> */
    public function toArray(): array
    {
        return [
            'cutoffTime' => $this->cutoffTime,
            'cutoffDaysBefore' => 1,
            'daysAhead' => $this->daysAhead,
            'selfCancelEnabled' => $this->selfCancelEnabled,
            'selfCancel' => ['daysBefore' => $this->selfCancelDaysBefore, 'time' => $this->selfCancelTime],
            'largeSelfCancel' => ['daysBefore' => $this->largeSelfCancelDaysBefore, 'time' => $this->largeSelfCancelTime],
            'largeOrder' => ['minQty' => $this->largeOrderMinQty, 'minTotalCzk' => $this->largeOrderMinTotalCzk],
        ];
    }
}
