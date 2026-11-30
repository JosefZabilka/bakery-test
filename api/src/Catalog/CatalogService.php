<?php

declare(strict_types=1);

namespace Bakery\Catalog;

use Bakery\Audit\AuditLog;
use Bakery\Auth\StaffSession;
use Bakery\Http\ApiError;
use Bakery\Pickup\PickupCalendar;
use Bakery\Pickup\ShopService;
use Bakery\Support\Clock;
use Bakery\Support\Database;
use Bakery\Support\DatabaseServer;
use Bakery\Support\Settings;

/**
 * Phase 2 website read side (Domů, Co pečeme, product detail, search) and the small
 * admin form for category page texts (Q8). Stock always comes from Stock via ProductService.
 */
final class CatalogService
{
    public const SEARCH_MIN = 2;
    public const SEARCH_MAX = 60;
    public const SEARCH_LIMIT = 20;
    public const FACTS_MAX = 5;
    public const TIPS_MAX = 5;
    /** Domů "V prodejně také" when the setting is missing (things sold only in the shop, not reservable). */
    public const IN_STORE_DEFAULT = ['Káva s sebou', 'Chlebíčky a bagety', 'Mléko a máslo z farmy', 'Domácí marmelády'];

    /** @var list<\DateTimeImmutable>|null */
    private ?array $bookable = null;

    public function __construct(
        private readonly \PDO $pdo,
        private readonly Clock $clock,
        private readonly Settings $settings,
        private readonly PickupCalendar $calendar,
        private readonly Stock $stock,
        private readonly ProductService $products,
        private readonly ShopService $shop,
        private readonly Media $media,
        private readonly PhotoProcessor $photos,
        private readonly AuditLog $audit,
    ) {}

    /**
     * Categories the website shows, in the admin's order: not archived or deleted, with at least
     * one visible product (T-1193: a new category appears with its first product).
     *
     * @return list<array<string, mixed>>
     */
    public function categories(): array
    {
        $rows = Database::all($this->pdo, 'SELECT c.*, COUNT(p.id) AS product_count FROM product_categories c
            LEFT JOIN products p ON p.category_id = c.id AND p.deleted_at IS NULL AND p.visible_on_web = 1
            WHERE c.archived_at IS NULL AND c.deleted_at IS NULL
            GROUP BY c.id HAVING COUNT(p.id) > 0 ORDER BY c.sort, c.id');

        return array_map(fn(array $r): array => $this->categoryView($r), $rows);
    }

    /**
     * GET /public/categories/{slug}: page texts + its products for the day (default: next bookable day).
     *
     * @return array<string, mixed>
     */
    public function categoryPage(string $slug, ?\DateTimeImmutable $date): array
    {
        $categories = $this->categories();
        $current = null;
        foreach ($categories as $c) {
            if ($c['slug'] === $slug) {
                $current = $c;
            }
        }
        if ($current === null) {
            throw new ApiError(404, 'not_found', 'Tuto kategorii nepečeme.');
        }
        $date ??= $this->defaultDate();
        $products = $this->withNextAvailable($this->products->offerWhere($date, 'c.slug = ?', [$slug]), $date);
        $reservable = array_filter($products, static fn(array $p): bool => $p['availability'] !== 'not_baked' || $p['nextAvailable'] !== null);

        return [
            'category' => $current,
            'date' => $date->format('Y-m-d'),
            'bookable' => $this->calendar->isBookable($date),
            'products' => $products,
            // W-M52 "Vánočky teď nepečeme": nothing of the category can be reserved on any coming day.
            'empty' => $reservable === [],
            'others' => array_values(array_filter($categories, static fn(array $c): bool => $c['slug'] !== $slug)),
            'offerCount' => array_sum(array_column($categories, 'productCount')),
        ];
    }

    /**
     * GET /public/products/{slug}?date=: detail with day tabs. When the asked (or default) day is
     * sold out or not baked, the first coming day that still has it is selected (W-M19).
     *
     * @return array<string, mixed>
     */
    public function productPage(string $slug, ?\DateTimeImmutable $requested): array
    {
        $row = Database::run($this->pdo, 'SELECT p.*, c.slug AS category_slug, c.name AS category_name FROM products p
            JOIN product_categories c ON c.id = p.category_id WHERE p.slug = ? AND ' . ProductService::ON_WEB, [$slug])->fetch();
        if (!is_array($row)) {
            throw new ApiError(404, 'not_found', 'Tento produkt jsme nenašli. Možná ho už nepečeme.');
        }
        $id = (int) $row['id'];
        $wanted = $requested ?? $this->defaultDate();

        $days = [];
        $firstFree = null;
        foreach ($this->calendar->horizon() as $day) {
            $bookable = $this->calendar->isBookable($day);
            $s = $this->stock->forDay($day, [$id])[$id];
            $availability = ProductService::availability($s);
            $free = $bookable && in_array($availability, ['available', 'last'], true);
            if ($free && $firstFree === null && $day >= $wanted) {
                $firstFree = $day;
            }
            $days[] = [
                'date' => $day->format('Y-m-d'),
                'weekday' => (int) $day->format('N'),
                'bookable' => $bookable,
                'availability' => $bookable ? $availability : 'unavailable',
                'remaining' => $bookable ? $s['remaining'] : null,
            ];
        }
        $wantedFree = false;
        foreach ($days as $d) {
            $wantedFree = $wantedFree || ($d['date'] === $wanted->format('Y-m-d') && in_array($d['availability'], ['available', 'last'], true));
        }
        $selected = $wantedFree ? $wanted : ($firstFree ?? $wanted);
        $card = $this->products->offerCards([$row], $selected)[0];

        return [
            'product' => $card + [
                'allergens' => Allergens::describe($row['allergens'] ?? null),
                'photos' => $card['photo'] === null ? [] : [$card['photo'], ...$this->media->gallery(is_string($row['gallery'] ?? null) ? $row['gallery'] : null)],
            ],
            'category' => $card['category'],
            'requestedDate' => $wanted->format('Y-m-d'),
            'selectedDate' => $selected->format('Y-m-d'),
            'movedToNextFreeDay' => $selected->format('Y-m-d') !== $wanted->format('Y-m-d'),
            'days' => $days,
            'related' => $this->products->offerWhere(
                $selected,
                'p.id <> ?',
                [$id, (int) $row['category_id']],
                '(p.category_id = ?) DESC, p.featured DESC, c.sort, p.sort, p.name',
                4,
            ),
        ];
    }

    /**
     * GET /public/search?q=&date=: diacritics- and case-insensitive ("rohlik" finds "Rohlík"),
     * every word must match the name, category or description; name matches first.
     *
     * @return array<string, mixed>
     */
    public function search(mixed $q, ?\DateTimeImmutable $date): array
    {
        $query = is_string($q) ? trim(preg_replace('/\s+/u', ' ', $q) ?? '') : '';
        $query = mb_substr($query, 0, self::SEARCH_MAX);
        $date ??= $this->defaultDate();
        $base = ['q' => $query, 'date' => $date->format('Y-m-d'), 'bookable' => $this->calendar->isBookable($date)];
        if (mb_strlen($query) < self::SEARCH_MIN) {
            return $base + ['tooShort' => true, 'results' => [], 'total' => 0, 'alternatives' => []];
        }

        $ai = DatabaseServer::SEARCH_COLLATION;
        $where = [];
        $params = [];
        foreach (array_slice(explode(' ', $query), 0, 5) as $word) {
            $like = '%' . addcslashes($word, '%_\\') . '%';
            $where[] = "(p.name COLLATE {$ai} LIKE ? OR c.name COLLATE {$ai} LIKE ? OR COALESCE(p.description, '') COLLATE {$ai} LIKE ?)";
            array_push($params, $like, $like, $like);
        }
        $prefix = addcslashes($query, '%_\\') . '%';
        $contains = '%' . addcslashes($query, '%_\\') . '%';
        $results = $this->products->offerWhere(
            $date,
            implode(' AND ', $where),
            [...$params, $prefix, $contains],
            "(p.name COLLATE {$ai} LIKE ?) DESC, (p.name COLLATE {$ai} LIKE ?) DESC, c.sort, p.sort, p.name",
            self::SEARCH_LIMIT,
        );

        return $base + [
            'tooShort' => false,
            'results' => $results,
            'total' => count($results),
            // W-M22 nothing found: offer what we bake instead (the page adds the phone from /public/settings).
            'alternatives' => $results === [] ? $this->featured($date, 4) : [],
        ];
    }

    /** @return array<string, mixed> GET /public/home */
    public function home(): array
    {
        $date = $this->defaultDate();
        $inStore = json_decode($this->settings->get('home_in_store_also', ''), true);

        return [
            'shop' => $this->shop->settings()['shop'],
            'status' => $this->shopStatus(),
            'categories' => $this->categories(),
            'inStoreAlso' => is_array($inStore) && array_is_list($inStore) ? array_values(array_filter($inStore, 'is_string')) : self::IN_STORE_DEFAULT,
            'date' => $date->format('Y-m-d'),
            'bookable' => $this->calendar->isBookable($date),
            'featured' => $this->featured($date, 8),
        ];
    }

    /**
     * Admin list (Kategorie, Kategorie na webu): every category that isn't deleted, active ones in
     * their order, archived ones after. productCount = visible on the website, productTotal = all
     * products that aren't deleted (they block a plain delete).
     *
     * @return list<array<string, mixed>>
     */
    public function adminCategories(?int $id = null): array
    {
        $rows = Database::all($this->pdo, 'SELECT c.*, COUNT(p.id) AS product_total,
                COALESCE(SUM(CASE WHEN p.visible_on_web = 1 THEN 1 ELSE 0 END), 0) AS product_count
            FROM product_categories c LEFT JOIN products p ON p.category_id = c.id AND p.deleted_at IS NULL
            WHERE c.deleted_at IS NULL' . ($id === null ? '' : ' AND c.id = ?') . '
            GROUP BY c.id ORDER BY (c.archived_at IS NOT NULL), c.sort, c.id', $id === null ? [] : [$id]);

        return array_map(fn(array $r): array => $this->categoryView($r) + [
            'sort' => (int) $r['sort'],
            'productTotal' => (int) $r['product_total'],
            'archivedAt' => $r['archived_at'] === null ? null : (new \DateTimeImmutable((string) $r['archived_at'], new \DateTimeZone('UTC')))->setTimezone(PickupCalendar::tz())->format(DATE_ATOM),
            // On the website = not archived and at least one visible product (same rule as categories()).
            'onWeb' => $r['archived_at'] === null && (int) $r['product_count'] > 0,
        ], $rows);
    }

    /** @return array<string, mixed> */
    public function adminCategory(int $id): array
    {
        return $this->adminCategories($id)[0] ?? throw new ApiError(404, 'not_found', 'Kategorie nenalezena.');
    }

    /**
     * PUT /admin/categories/{id}: name, title, lead, facts[], tips[], photoAlt; missing keys stay as they are.
     *
     * @param array<string, mixed> $body
     * @return array<string, mixed>
     */
    public function updateCategory(int $id, array $body, StaffSession $staff, string $ip): array
    {
        $data = $this->validateCategory($body);

        return Database::transaction($this->pdo, function () use ($id, $data, $staff, $ip): array {
            $this->categoryRow($id, true);
            $before = $this->adminCategory($id);
            $sets = [];
            $params = [];
            foreach ($data as $column => $value) {
                $sets[] = "`{$column}` = ?";
                $params[] = is_array($value) ? json_encode($value, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE) : $value;
            }
            $sets[] = '`updated_at` = ?';
            $params[] = $this->clock->nowDb();
            $params[] = $id;
            Database::run($this->pdo, 'UPDATE product_categories SET ' . implode(', ', $sets) . ' WHERE id = ?', $params);
            $after = $this->adminCategory($id);
            $this->audit->record($staff->userId, 'category.update', 'category', $id, $before, $after, $ip);

            return $after;
        });
    }

    /**
     * @param array{x: int, y: int, width: int, height: int}|null $crop
     * @return array<string, mixed>
     */
    public function uploadCategoryPhoto(int $id, string $file, int $size, ?array $crop, StaffSession $staff, string $ip): array
    {
        $row = $this->categoryRow($id);
        $result = $this->photos->process($file, $size, $id, $crop, 'categories');
        try {
            Database::transaction($this->pdo, function () use ($id, $result, $staff, $ip, $row): void {
                Database::run($this->pdo, 'UPDATE product_categories SET photo_path = ?, photo_variants = ?, updated_at = ? WHERE id = ?', [
                    $result['path'], json_encode($result['variants'], JSON_THROW_ON_ERROR), $this->clock->nowDb(), $id,
                ]);
                $this->audit->record($staff->userId, 'category.photo', 'category', $id, ['photo' => $row['photo_path']], ['photo' => $result['path']], $ip);
            });
        } catch (\Throwable $e) {
            $this->photos->remove($result['path'], json_encode($result['variants']) ?: null);
            throw $e;
        }
        $this->photos->remove(is_string($row['photo_path']) ? $row['photo_path'] : null, is_string($row['photo_variants']) ? $row['photo_variants'] : null);

        return $this->adminCategory($id);
    }

    /** First bookable day that isn't sold out (as the offer page), else tomorrow. */
    private function defaultDate(): \DateTimeImmutable
    {
        $first = $this->shop->days()['firstBookable'];

        return $first === null ? $this->calendar->today()->modify('+1 day') : PickupCalendar::parseDate($first);
    }

    /** @return list<array<string, mixed>> featured products of the day; without any featured, the first ones offered */
    private function featured(\DateTimeImmutable $date, int $limit): array
    {
        $featured = $this->products->offerWhere($date, 'p.featured = 1', [], 'c.sort, p.sort, p.name', $limit);

        return $featured !== [] ? $featured : $this->products->offerWhere($date, '1 = 1', [], 'c.sort, p.sort, p.name', $limit);
    }

    /**
     * Adds nextAvailable (first coming bookable day after $date that still has the product), for
     * "Znovu v so 28. 11." on sold-out cards and the empty state. One stock query per coming day.
     *
     * @param list<array<string, mixed>> $cards
     * @return list<array<string, mixed>>
     */
    private function withNextAvailable(array $cards, \DateTimeImmutable $date): array
    {
        $pending = [];
        foreach ($cards as $card) {
            if (!in_array($card['availability'], ['available', 'last'], true)) {
                $pending[(int) $card['id']] = true;
            }
        }
        $next = [];
        foreach ($this->bookableDays() as $day) {
            if ($pending === [] || $day <= $date) {
                continue;
            }
            foreach ($this->stock->forDay($day, array_keys($pending)) as $id => $s) {
                if (in_array(ProductService::availability($s), ['available', 'last'], true)) {
                    $next[$id] = $day->format('Y-m-d');
                    unset($pending[$id]);
                }
            }
        }

        return array_map(static fn(array $c): array => $c + [
            'nextAvailable' => in_array($c['availability'], ['available', 'last'], true) ? null : ($next[(int) $c['id']] ?? null),
        ], $cards);
    }

    /** @return list<\DateTimeImmutable> */
    private function bookableDays(): array
    {
        return $this->bookable ??= array_values(array_filter($this->calendar->horizon(), fn(\DateTimeImmutable $d): bool => $this->calendar->isBookable($d)));
    }

    /**
     * Open/closed badge of the address bar: open now (until when) or when it opens next.
     *
     * @return array{open: bool, closesAt: string|null, nextOpen: array{date: string, weekday: int, time: string}|null}
     */
    private function shopStatus(): array
    {
        $now = $this->clock->local();
        $hours = [];
        foreach (Database::all($this->pdo, 'SELECT weekday, open_time, close_time FROM opening_hours') as $h) {
            $hours[(int) $h['weekday']] = [substr((string) $h['open_time'], 0, 5), substr((string) $h['close_time'], 0, 5)];
        }
        $today = $this->calendar->today();
        $closed = Database::run($this->pdo, 'SELECT date FROM closed_days WHERE date BETWEEN ? AND ?', [
            $today->format('Y-m-d'), $today->modify('+14 days')->format('Y-m-d'),
        ])->fetchAll(\PDO::FETCH_COLUMN);
        $time = $now->format('H:i');
        for ($i = 0; $i <= 14; $i++) {
            $day = $today->modify("+{$i} days");
            $h = $hours[(int) $day->format('N')] ?? null;
            if ($h === null || in_array($day->format('Y-m-d'), $closed, true) || ($i === 0 && $time >= $h[1])) {
                continue;
            }
            if ($i === 0 && $time >= $h[0]) {
                return ['open' => true, 'closesAt' => $h[1], 'nextOpen' => null];
            }

            return ['open' => false, 'closesAt' => null, 'nextOpen' => ['date' => $day->format('Y-m-d'), 'weekday' => (int) $day->format('N'), 'time' => $h[0]]];
        }

        return ['open' => false, 'closesAt' => null, 'nextOpen' => null];
    }

    /**
     * @param array<string, mixed> $r product_categories row (+ product_count)
     * @return array<string, mixed>
     */
    private function categoryView(array $r): array
    {
        return [
            'id' => (int) $r['id'],
            'slug' => $r['slug'],
            'name' => $r['name'],
            'title' => $r['title'] ?? null,
            'lead' => $r['lead'] ?? null,
            'facts' => self::stringList($r['facts_json'] ?? null),
            'tips' => self::stringList($r['tips_json'] ?? null),
            'photo' => $this->media->photo(is_string($r['photo_path'] ?? null) ? $r['photo_path'] : null, is_string($r['photo_variants'] ?? null) ? $r['photo_variants'] : null, is_string($r['photo_alt'] ?? null) ? $r['photo_alt'] : null),
            // Domů / «Další kategorie» tile (4:5, seeded demo only); null = the tiles use `photo`,
            // also once the bakery uploaded its own category photo (no stale demo tile next to it).
            'tilePhoto' => is_string($r['photo_path'] ?? null) && str_starts_with($r['photo_path'], 'mock/')
                ? $this->media->photo(is_string($r['tile_photo_path'] ?? null) ? $r['tile_photo_path'] : null, is_string($r['tile_photo_variants'] ?? null) ? $r['tile_photo_variants'] : null)
                : null,
            'productCount' => (int) ($r['product_count'] ?? 0),
        ];
    }

    /** @return list<string> */
    private static function stringList(mixed $json): array
    {
        $list = is_string($json) ? json_decode($json, true) : null;

        return is_array($list) ? array_values(array_filter($list, 'is_string')) : [];
    }

    /**
     * @param array<string, mixed> $body
     * @return array<string, string|list<string>|null>
     */
    private function validateCategory(array $body): array
    {
        $data = [];
        $fields = [];
        $text = static fn(mixed $v): ?string => is_string($v) ? (trim(preg_replace('/\s+/u', ' ', $v) ?? '') ?: null) : null;
        if (array_key_exists('name', $body)) {
            $name = $text($body['name']);
            if ($name === null || mb_strlen($name) < 2 || mb_strlen($name) > 64) {
                $fields['name'] = 'Vyplňte název kategorie (2 až 64 znaků).';
            }
            $data['name'] = $name;
        }
        foreach (['title' => [120, 'Nadpis'], 'lead' => [400, 'Úvodní text']] as $key => [$max, $label]) {
            if (array_key_exists($key, $body)) {
                $value = $body[$key];
                if ($value !== null && (!is_string($value) || mb_strlen($value) > $max)) {
                    $fields[$key] = "{$label} může mít nejvýš {$max} znaků.";
                }
                $data[$key] = $text($value);
            }
        }
        if (array_key_exists('photoAlt', $body)) {
            $alt = $body['photoAlt'];
            if ($alt !== null && (!is_string($alt) || mb_strlen(trim($alt)) > ProductService::MAX_ALT)) {
                $fields['photoAlt'] = 'Popis fotky může mít nejvýš 200 znaků.';
            }
            $data['photo_alt'] = $text($alt);
        }
        foreach (['facts' => ['facts_json', self::FACTS_MAX, 120, 'Fakta'], 'tips' => ['tips_json', self::TIPS_MAX, 160, 'Tipy']] as $key => [$column, $count, $max, $label]) {
            if (!array_key_exists($key, $body)) {
                continue;
            }
            $list = $body[$key];
            $valid = is_array($list) && array_is_list($list) && count($list) <= $count
                && array_filter($list, static fn($v): bool => !is_string($v) || mb_strlen(trim($v)) === 0 || mb_strlen($v) > $max) === [];
            if (!$valid) {
                $fields[$key] = "{$label}: nejvýš {$count} řádků, každý 1 až {$max} znaků.";
            }
            $data[$column] = $valid ? array_map(static fn(string $v): string => (string) $text($v), $list) : [];
        }
        if ($fields !== []) {
            throw ApiError::validation($fields);
        }

        return $data;
    }

    /** @return array<string, mixed> */
    private function categoryRow(int $id, bool $forUpdate = false): array
    {
        $row = Database::run($this->pdo, 'SELECT * FROM product_categories WHERE id = ? AND deleted_at IS NULL' . ($forUpdate ? ' FOR UPDATE' : ''), [$id])->fetch();
        if (!is_array($row)) {
            throw new ApiError(404, 'not_found', 'Kategorie nenalezena.');
        }

        return $row;
    }
}
