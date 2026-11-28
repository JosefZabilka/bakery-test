<?php

declare(strict_types=1);

namespace Bakery\Reservations;

use Bakery\Http\ApiError;

/** Parses a cart from JSON: [{productId, qty}], merged per product. Prices never come from the client. */
final class Cart
{
    public const MAX_LINES = 50;
    public const MAX_QTY = 999;

    /** @return list<array{productId: int, qty: int}> */
    public static function parse(mixed $items, bool $allowEmpty = false): array
    {
        if (!is_array($items) || !array_is_list($items)) {
            throw ApiError::validation(['items' => 'Košík má neplatný tvar.']);
        }
        if (count($items) > self::MAX_LINES) {
            throw ApiError::validation(['items' => 'V košíku je příliš mnoho položek.']);
        }
        $merged = [];
        foreach ($items as $item) {
            $id = is_array($item) ? ($item['productId'] ?? null) : null;
            $qty = is_array($item) ? ($item['qty'] ?? null) : null;
            if (!is_int($id) || $id <= 0 || !is_int($qty) || $qty < 1 || $qty > self::MAX_QTY) {
                throw ApiError::validation(['items' => 'Počet kusů musí být 1 až ' . self::MAX_QTY . '.']);
            }
            $merged[$id] = min(self::MAX_QTY, ($merged[$id] ?? 0) + $qty);
        }
        if ($merged === [] && !$allowEmpty) {
            throw ApiError::validation(['items' => 'Košík je prázdný.']);
        }
        ksort($merged);
        $out = [];
        foreach ($merged as $id => $qty) {
            $out[] = ['productId' => $id, 'qty' => $qty];
        }

        return $out;
    }
}
