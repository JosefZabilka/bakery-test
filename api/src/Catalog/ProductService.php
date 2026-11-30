<?php

declare(strict_types=1);

namespace Bakery\Catalog;

use Bakery\Audit\AuditLog;
use Bakery\Auth\StaffSession;
use Bakery\Http\ApiError;
use Bakery\Pickup\PickupCalendar;
use Bakery\Support\Clock;
use Bakery\Support\CzechFormat;
use Bakery\Support\Database;

/**
 * Admin Produkty (E11–E25): list, add/edit, "Na webu", baking days, default and
 * one-day limits (never below what is already reserved), photo, soft delete + restore.
 * Limit changes lock the product row, the same lock reservations take (StockGuard).
 */
final class ProductService
{
    public const MAX_PRICE = 100_000;
    public const MAX_ALT = 200;
    public const MAX_LIMIT = 10_000;
    /**
     * Products the website shows (alias `p`): not deleted, «Na webu» on and in a category that is
     * neither archived nor deleted (T-1193). Reservations check the same thing.
     */
    public const ON_WEB = 'p.deleted_at IS NULL AND p.visible_on_web = 1 AND p.category_id IN (SELECT wc.id FROM product_categories wc WHERE wc.archived_at IS NULL AND wc.deleted_at IS NULL)';

    public function __construct(
        private readonly \PDO $pdo,
        private readonly Clock $clock,
        private readonly PickupCalendar $calendar,
        private readonly Stock $stock,
        private readonly Media $media,
        private readonly PhotoProcessor $photos,
        private readonly AuditLog $audit,
    ) {}

    /** @return array<string, mixed> */
    public function list(?string $category, string $q, bool $deleted, ?\DateTimeImmutable $date = null): array
    {
        $sql = 'SELECT p.*, c.slug AS category_slug, c.name AS category_name FROM products p JOIN product_categories c ON c.id = p.category_id WHERE '
            . ($deleted ? 'p.deleted_at IS NOT NULL' : 'p.deleted_at IS NULL');
        $params = [];
        if ($category !== null && $category !== '') {
            $sql .= ' AND c.slug = ?';
            $params[] = $category;
        }
        if ($q !== '') {
            $sql .= ' AND p.name LIKE ?';
            $params[] = '%' . addcslashes($q, '%_\\') . '%';
        }
        $rows = Database::all($this->pdo, $sql . ' ORDER BY c.sort, p.sort, p.name', $params);

        // Deleted categories are gone; archived ones stay at the end (their products still exist).
        $counts = Database::all($this->pdo, 'SELECT c.slug, c.name, c.archived_at, COUNT(p.id) AS n FROM product_categories c
            LEFT JOIN products p ON p.category_id = c.id AND p.deleted_at IS NULL WHERE c.deleted_at IS NULL
            GROUP BY c.id, c.slug, c.name, c.archived_at, c.sort ORDER BY (c.archived_at IS NOT NULL), c.sort, c.id');

        return [
            'date' => ($date ?? $this->calendar->today())->format('Y-m-d'),
            'products' => $this->views($rows, $date),
            'categories' => array_map(static fn(array $c): array => ['slug' => $c['slug'], 'name' => $c['name'], 'count' => (int) $c['n'], 'archived' => $c['archived_at'] !== null], $counts),
            'total' => array_sum(array_map(static fn(array $c): int => (int) $c['n'], $counts)),
        ];
    }

    /** @return array<string, mixed> */
    public function get(int $id, ?\DateTimeImmutable $date = null): array
    {
        return $this->views([$this->row($id)], $date)[0];
    }

    /**
     * @param array<string, mixed> $body
     * @return array<string, mixed>
     */
    public function create(array $body, StaffSession $staff, string $ip): array
    {
        return Database::transaction($this->pdo, function () use ($body, $staff, $ip): array {
            // Inside the transaction: the category lookup takes a shared lock, so a category being
            // deleted right now can't receive a new product (CatalogService::deleteCategory locks it).
            $data = $this->validate($body, null);
            $now = $this->clock->nowDb();
            $sort = (int) Database::run($this->pdo, 'SELECT COALESCE(MAX(sort), 0) + 1 FROM products WHERE category_id = ?', [$data['category_id']])->fetchColumn();
            Database::run($this->pdo, 'INSERT INTO products (category_id, name, slug, description, allergens, weight_g, price_czk, default_daily_limit, visible_on_web, featured, photo_alt, sort, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
                $data['category_id'], $data['name'], $this->uniqueSlug((string) $data['name'], null), $data['description'],
                isset($data['allergens']) ? json_encode($data['allergens'], JSON_THROW_ON_ERROR) : null, $data['weight_g'],
                $data['price_czk'], $data['default_daily_limit'], $data['visible_on_web'] ?? true ? 1 : 0, ($data['featured'] ?? false) ? 1 : 0, $data['photo_alt'] ?? null, $sort, $now,
            ]);
            $id = (int) $this->pdo->lastInsertId();
            $this->setBakingDays($id, $data['baking_days'] ?? [2, 3, 4, 5, 6]);
            $after = $this->get($id);
            $this->audit->record($staff->userId, 'product.create', 'product', $id, null, $after, $ip);

            return $after;
        });
    }

    /**
     * @param array<string, mixed> $body
     * @return array<string, mixed>
     */
    public function update(int $id, array $body, StaffSession $staff, string $ip): array
    {
        return Database::transaction($this->pdo, function () use ($id, $body, $staff, $ip): array {
            $row = $this->row($id, true);
            if ($row['deleted_at'] !== null) {
                throw new ApiError(409, 'deleted', 'Smazaný produkt nejde upravit. Nejdřív ho obnovte.');
            }
            $before = $this->views([$row])[0];
            $data = $this->validate($body, $row);
            if (array_key_exists('default_daily_limit', $data) && $data['default_daily_limit'] !== null) {
                $this->assertLimitCovers($id, (int) $data['default_daily_limit'], null);
            }
            $sets = [];
            $params = [];
            foreach (['category_id', 'name', 'description', 'allergens', 'weight_g', 'price_czk', 'default_daily_limit', 'visible_on_web', 'featured', 'photo_alt'] as $column) {
                if (array_key_exists($column, $data)) {
                    $sets[] = "`{$column}` = ?";
                    $params[] = match (true) {
                        is_bool($data[$column]) => (int) $data[$column],
                        is_array($data[$column]) => json_encode($data[$column], JSON_THROW_ON_ERROR),
                        default => $data[$column],
                    };
                }
            }
            if (isset($data['name']) && $data['name'] !== $row['name']) {
                $sets[] = '`slug` = ?';
                $params[] = $this->uniqueSlug((string) $data['name'], $id);
            }
            $sets[] = '`updated_at` = ?';
            $params[] = $this->clock->nowDb();
            $params[] = $id;
            Database::run($this->pdo, 'UPDATE products SET ' . implode(', ', $sets) . ' WHERE id = ?', $params);
            if (isset($data['baking_days'])) {
                $this->setBakingDays($id, $data['baking_days']);
            }
            $after = $this->get($id);
            $this->audit->record($staff->userId, 'product.update', 'product', $id, $before, $after, $ip);

            return $after;
        });
    }

    /** @return array<string, mixed> */
    public function delete(int $id, StaffSession $staff, string $ip): array
    {
        return $this->setDeleted($id, true, $staff, $ip);
    }

    /** @return array<string, mixed> */
    public function restore(int $id, StaffSession $staff, string $ip): array
    {
        return $this->setDeleted($id, false, $staff, $ip);
    }

    /**
     * PUT /admin/products/{id}/limits/{date}: {limit: int|null} sets the one-day limit
     * (null = no limit that day), {reset: true} goes back to the default.
     *
     * @param array<string, mixed> $body
     * @return array<string, mixed>
     */
    public function setDayLimit(int $id, \DateTimeImmutable $date, array $body, StaffSession $staff, string $ip): array
    {
        $reset = ($body['reset'] ?? false) === true;
        $limit = $body['limit'] ?? null;
        if (!$reset && !array_key_exists('limit', $body) || ($limit !== null && (!is_int($limit) || $limit < 0 || $limit > self::MAX_LIMIT))) {
            throw ApiError::validation(['limit' => 'Limit musí být celé číslo 0 až ' . self::MAX_LIMIT . ', nebo prázdný (bez limitu).']);
        }
        if ($date < $this->calendar->today()) {
            throw ApiError::validation(['date' => 'Limit jde nastavit jen na dnešek a dál.']);
        }

        return Database::transaction($this->pdo, function () use ($id, $date, $reset, $limit, $staff, $ip): array {
            $this->row($id, true);
            $ymd = $date->format('Y-m-d');
            $before = $this->stock->forDay($date, [$id])[$id] ?? null;
            if ($reset) {
                Database::run($this->pdo, 'DELETE FROM product_day_limits WHERE product_id = ? AND date = ?', [$id, $ymd]);
                $after = $this->stock->forDay($date, [$id])[$id];
                if ($after['limit'] !== null && $after['limit'] < $after['reserved']) {
                    throw ApiError::validation(['limit' => "Výchozí limit je nižší než už rezervovaných {$after['reserved']} ks. Nastavte limit aspoň na {$after['reserved']}."]);
                }
            } else {
                if (is_int($limit)) {
                    $this->assertLimitCovers($id, $limit, $date);
                }
                Database::run($this->pdo, 'INSERT INTO product_day_limits (product_id, date, daily_limit, updated_at) VALUES (?, ?, ?, ?)
                    ON DUPLICATE KEY UPDATE daily_limit = ?, updated_at = ?', [$id, $ymd, $limit, $now = $this->clock->nowDb(), $limit, $now]);
            }
            $after = $this->stock->forDay($date, [$id])[$id];
            $this->audit->record($staff->userId, 'product.day_limit', 'product', $id, ['date' => $ymd] + (array) $before, ['date' => $ymd] + $after, $ip);

            return ['date' => $ymd] + $after;
        });
    }

    /**
     * @param array{x: int, y: int, width: int, height: int}|null $crop
     * @return array<string, mixed>
     */
    public function uploadPhoto(int $id, string $file, int $size, ?array $crop, StaffSession $staff, string $ip): array
    {
        $row = $this->row($id);
        $result = $this->photos->process($file, $size, $id, $crop);
        try {
            Database::transaction($this->pdo, function () use ($id, $result, $staff, $ip, $row): void {
                Database::run($this->pdo, 'UPDATE products SET photo_path = ?, photo_variants = ?, updated_at = ? WHERE id = ?', [
                    $result['path'], json_encode($result['variants'], JSON_THROW_ON_ERROR), $this->clock->nowDb(), $id,
                ]);
                $this->audit->record($staff->userId, 'product.photo', 'product', $id, ['photo' => $row['photo_path']], ['photo' => $result['path']], $ip);
            });
        } catch (\Throwable $e) {
            $this->photos->remove($result['path'], json_encode($result['variants']) ?: null);
            throw $e;
        }
        $this->photos->remove(is_string($row['photo_path']) ? $row['photo_path'] : null, is_string($row['photo_variants']) ? $row['photo_variants'] : null);

        return $this->get($id);
    }

    /**
     * Customer offer for a day (W-M03): visible products with what's left.
     *
     * @return list<array<string, mixed>>
     */
    public function offer(\DateTimeImmutable $date, ?string $category): array
    {
        if ($category !== null && $category !== '') {
            return $this->offerWhere($date, 'c.slug = ?', [$category]);
        }

        return $this->offerWhere($date);
    }

    /**
     * Visible products matching an extra SQL condition (aliases p = products, c = product_categories),
     * as offer cards with the stock of $date. Ordered by category, then product order.
     *
     * @param list<scalar> $params
     * @return list<array<string, mixed>>
     */
    public function offerWhere(\DateTimeImmutable $date, string $where = '1 = 1', array $params = [], string $order = 'c.sort, p.sort, p.name', ?int $limit = null): array
    {
        $sql = 'SELECT p.*, c.slug AS category_slug, c.name AS category_name FROM products p JOIN product_categories c ON c.id = p.category_id
            WHERE ' . self::ON_WEB . ' AND (' . $where . ') ORDER BY ' . $order . ($limit === null ? '' : ' LIMIT ' . max(1, $limit));

        return $this->offerCards(Database::all($this->pdo, $sql, $params), $date);
    }

    /**
     * @param list<array<string, mixed>> $rows products joined with category_slug / category_name
     * @return list<array<string, mixed>>
     */
    public function offerCards(array $rows, \DateTimeImmutable $date): array
    {
        $ids = array_map(static fn(array $r): int => (int) $r['id'], $rows);
        $stock = $this->stock->forDay($date, $ids);
        $days = $this->bakingDays($ids);
        $out = [];
        foreach ($rows as $r) {
            $id = (int) $r['id'];
            $s = $stock[$id];
            $out[] = [
                'id' => $id,
                'name' => $r['name'],
                'slug' => $r['slug'],
                'category' => ['slug' => $r['category_slug'], 'name' => $r['category_name']],
                'description' => $r['description'],
                'weightG' => $r['weight_g'] === null ? null : (int) $r['weight_g'],
                'priceCzk' => (int) $r['price_czk'],
                'photo' => $this->media->photo(is_string($r['photo_path']) ? $r['photo_path'] : null, is_string($r['photo_variants']) ? $r['photo_variants'] : null, is_string($r['photo_alt'] ?? null) ? $r['photo_alt'] : null),
                'bakingDays' => $days[$id] ?? [],
                'featured' => (bool) ($r['featured'] ?? false),
                'remaining' => $s['remaining'],
                'availability' => self::availability($s),
            ];
        }

        return $out;
    }

    /** @param array{baked: bool, remaining: int|null} $stock one product's Stock::forDay entry */
    public static function availability(array $stock): string
    {
        return match (true) {
            !$stock['baked'] => 'not_baked',
            $stock['remaining'] === null => 'available',
            $stock['remaining'] === 0 => 'sold_out',
            $stock['remaining'] <= 5 => 'last',
            default => 'available',
        };
    }

    /**
     * @param array<string, mixed> $body
     * @param array<string, mixed>|null $row null = create (required fields)
     * @return array<string, mixed>
     */
    private function validate(array $body, ?array $row): array
    {
        $create = $row === null;
        $data = [];
        $fields = [];
        if ($create || array_key_exists('name', $body)) {
            $name = is_string($body['name'] ?? null) ? trim(preg_replace('/\s+/u', ' ', $body['name']) ?? '') : '';
            if (mb_strlen($name) < 2 || mb_strlen($name) > 120) {
                $fields['name'] = 'Vyplňte název (2 až 120 znaků).';
            }
            $data['name'] = $name;
        }
        if ($create || array_key_exists('category', $body)) {
            $slug = $body['category'] ?? null;
            $categoryId = is_string($slug) ? Database::run($this->pdo, 'SELECT id FROM product_categories WHERE slug = ? AND deleted_at IS NULL LOCK IN SHARE MODE', [$slug])->fetchColumn() : false;
            if ($categoryId === false) {
                $fields['category'] = 'Vyberte kategorii.';
            }
            $data['category_id'] = (int) $categoryId;
        }
        if ($create || array_key_exists('priceCzk', $body)) {
            $price = $body['priceCzk'] ?? null;
            if (!is_int($price) || $price <= 0 || $price > self::MAX_PRICE) {
                $fields['priceCzk'] = 'Cena musí být kladné celé číslo v Kč.';
            }
            $data['price_czk'] = $price;
        }
        if ($create || array_key_exists('dailyLimit', $body)) {
            $limit = $body['dailyLimit'] ?? null;
            if ($limit !== null && (!is_int($limit) || $limit < 0 || $limit > self::MAX_LIMIT)) {
                $fields['dailyLimit'] = 'Denní limit musí být celé číslo, nebo prázdný (bez limitu).';
            }
            $data['default_daily_limit'] = $limit;
        }
        if (array_key_exists('description', $body)) {
            $description = $body['description'];
            if ($description !== null && (!is_string($description) || mb_strlen($description) > 500)) {
                $fields['description'] = 'Popis může mít nejvýš 500 znaků.';
            }
            $data['description'] = is_string($description) && trim($description) !== '' ? trim($description) : null;
        } elseif ($create) {
            $data['description'] = null;
        }
        if (array_key_exists('photoAlt', $body)) {
            $alt = $body['photoAlt'];
            if ($alt !== null && (!is_string($alt) || mb_strlen(trim($alt)) > self::MAX_ALT)) {
                $fields['photoAlt'] = 'Popis fotky může mít nejvýš 200 znaků.';
            }
            $data['photo_alt'] = is_string($alt) && trim($alt) !== '' ? trim(preg_replace('/\s+/u', ' ', $alt) ?? '') : null;
        }
        if (array_key_exists('weightG', $body)) {
            $weight = $body['weightG'];
            if ($weight !== null && (!is_int($weight) || $weight <= 0 || $weight > 100_000)) {
                $fields['weightG'] = 'Hmotnost zadejte v gramech.';
            }
            $data['weight_g'] = $weight;
        } elseif ($create) {
            $data['weight_g'] = null;
        }
        if (array_key_exists('visibleOnWeb', $body)) {
            if (!is_bool($body['visibleOnWeb'])) {
                $fields['visibleOnWeb'] = 'Neplatná hodnota.';
            }
            $data['visible_on_web'] = (bool) $body['visibleOnWeb'];
        }
        if (array_key_exists('featured', $body)) {
            if (!is_bool($body['featured'])) {
                $fields['featured'] = 'Neplatná hodnota.';
            }
            $data['featured'] = (bool) $body['featured'];
        }
        if (array_key_exists('allergens', $body)) {
            $allergens = Allergens::parse($body['allergens']);
            if ($allergens === false) {
                $fields['allergens'] = 'Alergeny vyberte ze seznamu 1 až 14, nebo nechte prázdné.';
            }
            $data['allergens'] = $allergens === false ? null : $allergens;
        }
        if (array_key_exists('bakingDays', $body)) {
            $days = $body['bakingDays'];
            $valid = is_array($days) && array_is_list($days) && $days !== []
                && array_filter($days, static fn($d): bool => !is_int($d) || $d < 1 || $d > 7) === [];
            if (!$valid) {
                $fields['bakingDays'] = 'Vyberte aspoň jeden den, kdy produkt pečete.';
            }
            $data['baking_days'] = $valid ? array_values(array_unique($days)) : [];
        }
        if ($fields !== []) {
            throw ApiError::validation($fields);
        }

        return $data;
    }

    /** The limit must cover what is already reserved on every coming day without a one-day override (or on $date). */
    private function assertLimitCovers(int $id, int $limit, ?\DateTimeImmutable $date): void
    {
        $params = [$id];
        $sql = 'SELECT r.pickup_date, SUM(ri.qty) AS reserved FROM reservation_items ri JOIN reservations r ON r.id = ri.reservation_id
            WHERE ri.product_id = ? AND r.status IN (' . Database::placeholders(PickupCalendar::ACTIVE) . ')';
        array_push($params, ...PickupCalendar::ACTIVE);
        if ($date !== null) {
            $sql .= ' AND r.pickup_date = ?';
            $params[] = $date->format('Y-m-d');
        } else {
            $sql .= ' AND r.pickup_date >= ? AND NOT EXISTS (SELECT 1 FROM product_day_limits l WHERE l.product_id = ri.product_id AND l.date = r.pickup_date)';
            $params[] = $this->calendar->today()->format('Y-m-d');
        }
        $worst = Database::run($this->pdo, $sql . ' GROUP BY r.pickup_date HAVING reserved > ? ORDER BY reserved DESC LIMIT 1', [...$params, $limit])->fetch();
        if (is_array($worst)) {
            $day = CzechFormat::day(PickupCalendar::parseDate($worst['pickup_date']));
            throw ApiError::validation([($date === null ? 'dailyLimit' : 'limit') => "Limit nejde snížit pod už rezervované kusy ({$worst['reserved']} ks na {$day})."]);
        }
    }

    /** @return array<string, mixed> */
    private function setDeleted(int $id, bool $deleted, StaffSession $staff, string $ip): array
    {
        return Database::transaction($this->pdo, function () use ($id, $deleted, $staff, $ip): array {
            $row = $this->row($id, true);
            if (($row['deleted_at'] !== null) === $deleted) {
                return $this->get($id);
            }
            if (!$deleted && $row['category_deleted_at'] !== null) {
                throw new ApiError(409, 'category_deleted', 'Kategorie tohoto produktu je smazaná, produkt už nejde obnovit. Přidejte ho znovu do jiné kategorie.');
            }
            Database::run($this->pdo, 'UPDATE products SET deleted_at = ?, updated_at = ? WHERE id = ?', [$deleted ? $this->clock->nowDb() : null, $this->clock->nowDb(), $id]);
            $this->audit->record(
                $staff->userId,
                $deleted ? 'product.delete' : 'product.restore',
                'product',
                $id,
                ['deletedAt' => $row['deleted_at']],
                ['deleted' => $deleted],
                $ip
            );

            return $this->get($id);
        });
    }

    /** @return array<string, mixed> */
    private function row(int $id, bool $forUpdate = false): array
    {
        $row = Database::run($this->pdo, 'SELECT p.*, c.slug AS category_slug, c.name AS category_name, c.deleted_at AS category_deleted_at FROM products p
            JOIN product_categories c ON c.id = p.category_id WHERE p.id = ?' . ($forUpdate ? ' FOR UPDATE' : ''), [$id])->fetch();
        if (!is_array($row)) {
            throw new ApiError(404, 'not_found', 'Produkt nenalezen.');
        }

        return $row;
    }

    /**
     * @param list<array<string, mixed>> $rows
     * @return list<array<string, mixed>>
     */
    private function views(array $rows, ?\DateTimeImmutable $date = null): array
    {
        $ids = array_map(static fn(array $r): int => (int) $r['id'], $rows);
        $days = $this->bakingDays($ids);
        $today = (int) $this->calendar->today()->format('N');
        // Stock of the day (default today) for the "Dnes" badge, the one-day limit and phone orders.
        $stockDate = $date ?? $this->calendar->today();
        $stock = $this->stock->forDay($stockDate, $ids);

        return array_map(fn(array $r): array => [
            'id' => (int) $r['id'],
            'name' => $r['name'],
            'slug' => $r['slug'],
            'category' => ['slug' => $r['category_slug'], 'name' => $r['category_name']],
            'description' => $r['description'],
            'weightG' => $r['weight_g'] === null ? null : (int) $r['weight_g'],
            'priceCzk' => (int) $r['price_czk'],
            'dailyLimit' => $r['default_daily_limit'] === null ? null : (int) $r['default_daily_limit'],
            'visibleOnWeb' => (bool) $r['visible_on_web'],
            'featured' => (bool) ($r['featured'] ?? false),
            'allergens' => Allergens::codes($r['allergens'] ?? null),
            'bakingDays' => $days[(int) $r['id']] ?? [],
            'bakesToday' => in_array($today, $days[(int) $r['id']] ?? [], true),
            'photo' => $this->media->photo(is_string($r['photo_path']) ? $r['photo_path'] : null, is_string($r['photo_variants']) ? $r['photo_variants'] : null, is_string($r['photo_alt'] ?? null) ? $r['photo_alt'] : null),
            'deletedAt' => $r['deleted_at'] === null ? null : (new \DateTimeImmutable((string) $r['deleted_at'], new \DateTimeZone('UTC')))->setTimezone(PickupCalendar::tz())->format(DATE_ATOM),
            'stock' => isset($stock[(int) $r['id']]) ? [
                'date' => $stockDate->format('Y-m-d'),
                'baked' => $stock[(int) $r['id']]['baked'],
                'limit' => $stock[(int) $r['id']]['limit'],
                'reserved' => $stock[(int) $r['id']]['reserved'],
                'remaining' => $stock[(int) $r['id']]['remaining'],
                'override' => $stock[(int) $r['id']]['override'],
            ] : null,
        ], $rows);
    }

    /**
     * @param list<int> $ids
     * @return array<int, list<int>>
     */
    private function bakingDays(array $ids): array
    {
        if ($ids === []) {
            return [];
        }
        $out = [];
        foreach (Database::all($this->pdo, 'SELECT product_id, weekday FROM product_baking_days WHERE product_id IN (' . Database::placeholders($ids) . ') ORDER BY weekday', $ids) as $r) {
            $out[(int) $r['product_id']][] = (int) $r['weekday'];
        }

        return $out;
    }

    /** @param list<int> $days */
    private function setBakingDays(int $id, array $days): void
    {
        Database::run($this->pdo, 'DELETE FROM product_baking_days WHERE product_id = ?', [$id]);
        $stmt = $this->pdo->prepare('INSERT INTO product_baking_days (product_id, weekday) VALUES (?, ?)');
        foreach ($days as $day) {
            $stmt->execute([$id, $day]);
        }
    }

    private function uniqueSlug(string $name, ?int $exceptId): string
    {
        $base = strtr(mb_strtolower($name), [
            'á' => 'a', 'č' => 'c', 'ď' => 'd', 'é' => 'e', 'ě' => 'e', 'í' => 'i', 'ň' => 'n', 'ó' => 'o', 'ř' => 'r',
            'š' => 's', 'ť' => 't', 'ú' => 'u', 'ů' => 'u', 'ý' => 'y', 'ž' => 'z', 'ä' => 'a', 'ö' => 'o', 'ü' => 'u',
        ]);
        $base = trim(preg_replace('/[^a-z0-9]+/', '-', $base) ?? '', '-');
        $base = $base === '' ? 'produkt' : substr($base, 0, 120);
        for ($i = 1; ; $i++) {
            $slug = $i === 1 ? $base : "{$base}-{$i}";
            $taken = Database::run($this->pdo, 'SELECT id FROM products WHERE slug = ? AND id <> ?', [$slug, $exceptId ?? 0])->fetchColumn();
            if ($taken === false) {
                return $slug;
            }
        }
    }
}
