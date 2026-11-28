<?php

declare(strict_types=1);

namespace Bakery\Reservations;

/**
 * Result of a StockGuard check. Lines carry the requested and the possible quantity
 * (issue: reduced | sold_out | not_baked | unavailable), so a 409 can return the adjusted cart.
 *
 * @phpstan-type Line array{productId: int, name: string|null, unitPriceCzk: int, requested: int, qty: int, remaining: int|null, issue: string|null}
 * @phpstan-type Window array{id: int, start: string, end: string, capacity: int, used: int, free: int}
 */
final class CartCheck
{
    /**
     * @param list<Line> $lines
     * @param Window|null $window null = unknown window for that day
     */
    public function __construct(
        public readonly array $lines,
        public readonly ?int $windowId,
        public readonly ?array $window,
    ) {}

    public function stockChanged(): bool
    {
        foreach ($this->lines as $line) {
            if ($line['issue'] !== null) {
                return true;
            }
        }

        return false;
    }

    public function windowKnown(): bool
    {
        return $this->windowId === null || $this->window !== null;
    }

    public function windowFull(): bool
    {
        return $this->window !== null && $this->window['free'] <= 0;
    }

    public function pieces(): int
    {
        return array_sum(array_column($this->lines, 'qty'));
    }

    public function totalCzk(): int
    {
        $total = 0;
        foreach ($this->lines as $line) {
            $total += $line['qty'] * $line['unitPriceCzk'];
        }

        return $total;
    }

    /** @return list<array{productId: int, qty: int}> the cart that would fit now */
    public function adjustedItems(): array
    {
        $out = [];
        foreach ($this->lines as $line) {
            if ($line['qty'] > 0) {
                $out[] = ['productId' => $line['productId'], 'qty' => $line['qty']];
            }
        }

        return $out;
    }

    /** @return array<string, mixed> */
    public function toArray(): array
    {
        return [
            'lines' => array_map(static fn(array $l): array => $l + ['lineTotalCzk' => $l['qty'] * $l['unitPriceCzk']], $this->lines),
            'items' => $this->adjustedItems(),
            'pieces' => $this->pieces(),
            'totalCzk' => $this->totalCzk(),
            'changed' => $this->stockChanged(),
            'window' => $this->window,
            'windowFull' => $this->windowFull(),
        ];
    }
}
