<?php

declare(strict_types=1);

namespace Bakery\Catalog;

/** The 14 EU allergens (Regulation 1169/2011, Annex II), stored on products as their numbers (Q9). */
final class Allergens
{
    public const NAMES = [
        1 => 'Obiloviny obsahující lepek',
        2 => 'Korýši',
        3 => 'Vejce',
        4 => 'Ryby',
        5 => 'Arašídy',
        6 => 'Sója',
        7 => 'Mléko',
        8 => 'Skořápkové plody',
        9 => 'Celer',
        10 => 'Hořčice',
        11 => 'Sezam',
        12 => 'Oxid siřičitý a siřičitany',
        13 => 'Vlčí bob (lupina)',
        14 => 'Měkkýši',
    ];

    /**
     * Admin input: null (not filled in yet) or a list of numbers 1–14 ([] = contains none).
     *
     * @return list<int>|null|false false = invalid
     */
    public static function parse(mixed $value): array|null|false
    {
        if ($value === null) {
            return null;
        }
        if (!is_array($value) || !array_is_list($value) || array_filter($value, static fn($c): bool => !is_int($c) || !isset(self::NAMES[$c])) !== []) {
            return false;
        }
        $codes = array_values(array_unique($value));
        sort($codes);

        return $codes;
    }

    /** @return list<int>|null from the JSON column */
    public static function codes(mixed $json): ?array
    {
        if (!is_string($json)) {
            return null;
        }
        $codes = self::parse(json_decode($json, true));

        return is_array($codes) ? $codes : null;
    }

    /** @return list<array{code: int, name: string}>|null for the product detail */
    public static function describe(mixed $json): ?array
    {
        $codes = self::codes($json);

        return $codes === null ? null : array_map(static fn(int $c): array => ['code' => $c, 'name' => self::NAMES[$c]], $codes);
    }
}
