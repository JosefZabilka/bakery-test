<?php

declare(strict_types=1);

namespace Bakery\Stats;

use Bakery\Http\ApiError;
use Bakery\Support\Database;

/**
 * from/to (pickup days, inclusive), fulfilment and category of every Statistiky call.
 * Max range 3 years. The previous period has the same length and ends the day before.
 */
final class StatsFilter
{
    public const MAX_DAYS = 3 * 366;

    private function __construct(
        public readonly \DateTimeImmutable $from,
        public readonly \DateTimeImmutable $to,
        public readonly string $fulfilment,
        public readonly ?int $categoryId,
        public readonly ?string $categorySlug,
    ) {}

    /** @param array<string, mixed> $input query or JSON body */
    public static function from(array $input, \PDO $pdo): self
    {
        $fields = [];
        $from = self::date($input['from'] ?? null);
        $to = self::date($input['to'] ?? null);
        if ($from === null) {
            $fields['from'] = 'Zadejte datum od (RRRR-MM-DD).';
        }
        if ($to === null) {
            $fields['to'] = 'Zadejte datum do (RRRR-MM-DD).';
        }
        if ($from !== null && $to !== null) {
            if ($to < $from) {
                $fields['to'] = 'Datum do je před datem od.';
            } elseif (self::days($from, $to) > self::MAX_DAYS) {
                $fields['to'] = 'Období může mít nejvýše 3 roky.';
            }
        }
        $fulfilment = $input['fulfilment'] ?? 'all';
        $fulfilment = $fulfilment === '' ? 'all' : $fulfilment;
        if (!in_array($fulfilment, ['all', 'pickup', 'delivery'], true)) {
            $fields['fulfilment'] = 'Způsob je all, pickup nebo delivery.';
        }
        $category = $input['category'] ?? null;
        $categoryId = null;
        $categorySlug = null;
        if ($category !== null && $category !== '' && $category !== 'all') {
            $row = is_string($category) || is_int($category)
                ? Database::run($pdo, 'SELECT id, slug FROM product_categories WHERE slug = ? OR id = ?', [(string) $category, ctype_digit((string) $category) ? (int) $category : 0])->fetch()
                : false;
            if (!is_array($row)) {
                $fields['category'] = 'Neznámá kategorie.';
            } else {
                $categoryId = (int) $row['id'];
                $categorySlug = (string) $row['slug'];
            }
        }
        if ($fields !== [] || $from === null) {
            throw ApiError::validation($fields);
        }

        return new self($from, $to, (string) $fulfilment, $categoryId, $categorySlug);
    }

    public function previous(): self
    {
        $days = $this->days($this->from, $this->to);
        $prevTo = $this->from->modify('-1 day');

        return new self($prevTo->modify('-' . ($days - 1) . ' days'), $prevTo, $this->fulfilment, $this->categoryId, $this->categorySlug);
    }

    public function length(): int
    {
        return self::days($this->from, $this->to);
    }

    /** "day" up to 62 days, "week" up to a year, then "month". */
    public function granularity(): string
    {
        $days = $this->length();

        return $days <= 62 ? 'day' : ($days <= 366 ? 'week' : 'month');
    }

    /**
     * WHERE over reservations r for this filter (status is up to the caller).
     *
     * @return array{0: string, 1: list<mixed>}
     */
    public function where(): array
    {
        $sql = 'r.pickup_date BETWEEN ? AND ?';
        $params = [$this->from->format('Y-m-d'), $this->to->format('Y-m-d')];
        if ($this->fulfilment !== 'all') {
            $sql .= ' AND r.fulfilment = ?';
            $params[] = $this->fulfilment;
        }
        if ($this->categoryId !== null) {
            $sql .= ' AND EXISTS (SELECT 1 FROM reservation_items fi JOIN products fp ON fp.id = fi.product_id WHERE fi.reservation_id = r.id AND fp.category_id = ?)';
            $params[] = $this->categoryId;
        }

        return [$sql, $params];
    }

    /**
     * Amount and pieces of an order: the whole order, or only the category's item lines
     * (unit_price_snapshot × qty) with a category filter.
     *
     * @return array{0: string, 1: string, 2: list<mixed>} amount SQL, pieces SQL, their params
     */
    public function measures(): array
    {
        if ($this->categoryId === null) {
            return ['r.total_czk', 'r.item_count', []];
        }
        $line = 'FROM reservation_items mi JOIN products mp ON mp.id = mi.product_id WHERE mi.reservation_id = r.id AND mp.category_id = ?';

        return ["(SELECT SUM(mi.unit_price_snapshot * mi.qty) {$line})", "(SELECT SUM(mi.qty) {$line})", [$this->categoryId, $this->categoryId]];
    }

    /** @return array<string, mixed> */
    public function toArray(): array
    {
        return [
            'from' => $this->from->format('Y-m-d'),
            'to' => $this->to->format('Y-m-d'),
            'fulfilment' => $this->fulfilment,
            'category' => $this->categorySlug,
        ];
    }

    private static function date(mixed $value): ?\DateTimeImmutable
    {
        if (!is_string($value) || preg_match('/^\d{4}-\d{2}-\d{2}$/', $value) !== 1) {
            return null;
        }
        $date = \DateTimeImmutable::createFromFormat('!Y-m-d', $value, new \DateTimeZone('Europe/Prague'));

        return $date !== false && $date->format('Y-m-d') === $value ? $date : null;
    }

    private static function days(\DateTimeImmutable $from, \DateTimeImmutable $to): int
    {
        return (int) $from->diff($to)->days + 1;
    }
}
