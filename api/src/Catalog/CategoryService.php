<?php

declare(strict_types=1);

namespace Bakery\Catalog;

use Bakery\Audit\AuditLog;
use Bakery\Auth\StaffSession;
use Bakery\Http\ApiError;
use Bakery\Support\Clock;
use Bakery\Support\Database;

/**
 * Category management in the admin (T-1193, Produkty › Kategorie): create, rename (+ web address),
 * reorder, archive/restore and delete. Page texts and the photo stay in CatalogService (Kategorie
 * na webu). Every write locks all category rows first, so name/slug checks and the order can't
 * race with a parallel write.
 *
 * Rules: name 2–64 characters, unique (case-insensitive) among active AND archived categories;
 * web address [a-z0-9-] up to 32 characters, unique. Archived = hidden on the website together
 * with its products (reservations keep their items). Delete is refused (409 category_not_empty)
 * while products are in the category, unless the request moves them to another active category
 * or deletes them too, in the same transaction. A deleted category keeps its row (deleted_at,
 * slug «~<id>») because deleted products and statistics still point at it.
 */
final class CategoryService
{
    public const NAME_MIN = 2;
    public const NAME_MAX = 64;
    public const SLUG_MAX = 32;
    private const SLUG_PATTERN = '/^[a-z0-9]+(?:-[a-z0-9]+)*$/';

    public function __construct(
        private readonly \PDO $pdo,
        private readonly Clock $clock,
        private readonly AuditLog $audit,
        private readonly CatalogService $catalog,
    ) {}

    /**
     * POST /admin/categories {name, slug?}: a new category at the end of the order. It shows on the
     * website as soon as it has a visible product.
     *
     * @param array<string, mixed> $body
     * @return array<string, mixed>
     */
    public function create(array $body, StaffSession $staff, string $ip): array
    {
        return Database::transaction($this->pdo, function () use ($body, $staff, $ip): array {
            $rows = $this->lockAll();
            $name = $this->validName($body['name'] ?? null, $rows, null);
            $slug = $this->validSlug($body['slug'] ?? null, $name, $rows, null);
            Database::run($this->pdo, 'INSERT INTO product_categories (slug, name, sort, updated_at) VALUES (?, ?, ?, ?)', [
                $slug, $name, $this->nextSort($rows), $this->clock->nowDb(),
            ]);
            $id = (int) $this->pdo->lastInsertId();
            $after = $this->catalog->adminCategory($id);
            $this->audit->record($staff->userId, 'category.create', 'category', $id, null, ['name' => $name, 'slug' => $slug], $ip);

            return $after;
        });
    }

    /**
     * PATCH /admin/categories/{id} {name?, slug?}: rename and/or change the web address.
     *
     * @param array<string, mixed> $body
     * @return array<string, mixed>
     */
    public function rename(int $id, array $body, StaffSession $staff, string $ip): array
    {
        return Database::transaction($this->pdo, function () use ($id, $body, $staff, $ip): array {
            $rows = $this->lockAll();
            $row = $this->find($rows, $id);
            $name = array_key_exists('name', $body) ? $this->validName($body['name'], $rows, $id) : (string) $row['name'];
            $slug = array_key_exists('slug', $body) ? $this->validSlug($body['slug'], $name, $rows, $id) : (string) $row['slug'];
            if ($name !== $row['name'] || $slug !== $row['slug']) {
                Database::run($this->pdo, 'UPDATE product_categories SET name = ?, slug = ?, updated_at = ? WHERE id = ?', [$name, $slug, $this->clock->nowDb(), $id]);
                $this->audit->record($staff->userId, 'category.rename', 'category', $id, ['name' => $row['name'], 'slug' => $row['slug']], ['name' => $name, 'slug' => $slug], $ip);
            }

            return $this->catalog->adminCategory($id);
        });
    }

    /**
     * PUT /admin/categories/order {ids: [...]}: the active categories in their new order (all of
     * them, each once). A list made from an older state answers 409 stale_order.
     *
     * @param array<string, mixed> $body
     * @return list<array<string, mixed>>
     */
    public function reorder(array $body, StaffSession $staff, string $ip): array
    {
        $ids = $body['ids'] ?? null;
        if (!is_array($ids) || !array_is_list($ids) || array_filter($ids, static fn($v): bool => !is_int($v)) !== []) {
            throw ApiError::validation(['ids' => 'Pošlete seznam kategorií v novém pořadí.']);
        }

        return Database::transaction($this->pdo, function () use ($ids, $staff, $ip): array {
            $active = array_values(array_filter($this->lockAll(), static fn(array $r): bool => $r['archived_at'] === null));
            $before = array_map(static fn(array $r): int => (int) $r['id'], $active);
            $sortedNew = $ids;
            $sortedOld = $before;
            sort($sortedNew);
            sort($sortedOld);
            if ($sortedNew !== $sortedOld) {
                throw new ApiError(409, 'stale_order', 'Kategorie se mezitím změnily. Obnovte stránku a seřaďte je znovu.');
            }
            if ($ids !== $before) {
                $stmt = $this->pdo->prepare('UPDATE product_categories SET sort = ? WHERE id = ?');
                foreach ($ids as $i => $id) {
                    $stmt->execute([$i + 1, $id]);
                }
                $this->audit->record($staff->userId, 'category.reorder', 'category', null, ['ids' => $before], ['ids' => $ids], $ip);
            }

            return $this->catalog->adminCategories();
        });
    }

    /**
     * POST /admin/categories/{id}/archive: hidden on the website with its products; idempotent.
     *
     * @return array<string, mixed>
     */
    public function archive(int $id, StaffSession $staff, string $ip): array
    {
        return Database::transaction($this->pdo, function () use ($id, $staff, $ip): array {
            $row = $this->find($this->lockAll(), $id);
            if ($row['archived_at'] === null) {
                Database::run($this->pdo, 'UPDATE product_categories SET archived_at = ?, updated_at = ? WHERE id = ?', [$this->clock->nowDb(), $this->clock->nowDb(), $id]);
                $this->audit->record($staff->userId, 'category.archive', 'category', $id, ['archivedAt' => null], ['archived' => true], $ip);
            }

            return $this->catalog->adminCategory($id);
        });
    }

    /**
     * POST /admin/categories/{id}/restore: back on the website, at the end of the order; idempotent.
     *
     * @return array<string, mixed>
     */
    public function restore(int $id, StaffSession $staff, string $ip): array
    {
        return Database::transaction($this->pdo, function () use ($id, $staff, $ip): array {
            $rows = $this->lockAll();
            $row = $this->find($rows, $id);
            if ($row['archived_at'] !== null) {
                Database::run($this->pdo, 'UPDATE product_categories SET archived_at = NULL, sort = ?, updated_at = ? WHERE id = ?', [$this->nextSort($rows), $this->clock->nowDb(), $id]);
                $this->audit->record($staff->userId, 'category.restore', 'category', $id, ['archivedAt' => $row['archived_at']], ['archived' => false], $ip);
            }

            return $this->catalog->adminCategory($id);
        });
    }

    /**
     * DELETE /admin/categories/{id} {products?: 'move'|'delete', moveTo?: id}. Final. With products
     * in the category the request must say what happens to them: `move` moves every product of the
     * category (deleted ones too, so they stay restorable) to the active category `moveTo`;
     * `delete` deletes them as Produkty › Smazat does (reservations keep their items).
     *
     * @param array<string, mixed> $body
     * @return array{deleted: int, products: int, movedTo: array<string, mixed>|null}
     */
    public function delete(int $id, array $body, StaffSession $staff, string $ip): array
    {
        return Database::transaction($this->pdo, function () use ($id, $body, $staff, $ip): array {
            $rows = $this->lockAll();
            $row = $this->find($rows, $id);
            $products = Database::all($this->pdo, 'SELECT id FROM products WHERE category_id = ? AND deleted_at IS NULL FOR UPDATE', [$id]);
            $count = count($products);
            $mode = $body['products'] ?? null;
            $target = null;
            $now = $this->clock->nowDb();
            if ($count > 0 && $mode === 'move') {
                $moveTo = $body['moveTo'] ?? null;
                $target = is_int($moveTo) && $moveTo !== $id ? ($rows[$moveTo] ?? null) : null;
                if ($target === null || $target['archived_at'] !== null) {
                    throw ApiError::validation(['moveTo' => 'Vyberte kategorii, kam produkty přesunout.']);
                }
                $offset = (int) Database::run($this->pdo, 'SELECT COALESCE(MAX(sort), 0) FROM products WHERE category_id = ?', [$moveTo])->fetchColumn();
                Database::run($this->pdo, 'UPDATE products SET category_id = ?, sort = sort + ?, updated_at = ? WHERE category_id = ?', [$moveTo, $offset, $now, $id]);
            } elseif ($count > 0 && $mode === 'delete') {
                Database::run($this->pdo, 'UPDATE products SET deleted_at = ?, updated_at = ? WHERE category_id = ? AND deleted_at IS NULL', [$now, $now, $id]);
            } elseif ($count > 0) {
                throw new ApiError(
                    409,
                    'category_not_empty',
                    "Kategorii „{$row['name']}“ nejde smazat, protože jsou v ní produkty ({$count}). Přesuňte je nejdřív do jiné kategorie.",
                    [],
                    ['productCount' => $count],
                );
            }
            Database::run($this->pdo, "UPDATE product_categories SET deleted_at = ?, archived_at = NULL, slug = CONCAT('~', id), updated_at = ? WHERE id = ?", [$now, $now, $id]);
            $this->audit->record($staff->userId, 'category.delete', 'category', $id, ['name' => $row['name'], 'slug' => $row['slug']], [
                'products' => $count === 0 ? null : $mode,
                'productIds' => array_map(static fn(array $p): int => (int) $p['id'], $products),
                'moveTo' => $target === null ? null : (int) $target['id'],
            ], $ip);

            return ['deleted' => $id, 'products' => $count, 'movedTo' => $target === null ? null : $this->catalog->adminCategory((int) $target['id'])];
        });
    }

    /**
     * Web address from a name: lowercase, no diacritics, words joined by «-», at most 32 characters.
     */
    public static function slugify(string $name): string
    {
        $ascii = strtr(mb_strtolower($name), [
            'á' => 'a', 'č' => 'c', 'ď' => 'd', 'é' => 'e', 'ě' => 'e', 'í' => 'i', 'ň' => 'n', 'ó' => 'o', 'ř' => 'r',
            'š' => 's', 'ť' => 't', 'ú' => 'u', 'ů' => 'u', 'ý' => 'y', 'ž' => 'z', 'ä' => 'a', 'ö' => 'o', 'ü' => 'u',
            'ľ' => 'l', 'ĺ' => 'l', 'ŕ' => 'r', 'ô' => 'o',
        ]);
        $slug = trim(preg_replace('/[^a-z0-9]+/', '-', $ascii) ?? '', '-');

        return rtrim(substr($slug, 0, self::SLUG_MAX), '-');
    }

    /** Comparison key of a name: case and inner spaces don't make a different category. */
    public static function nameKey(string $name): string
    {
        return mb_strtolower(trim(preg_replace('/\s+/u', ' ', $name) ?? ''));
    }

    /**
     * Every category that isn't deleted, locked for this transaction, keyed by id.
     *
     * @return array<int, array<string, mixed>>
     */
    private function lockAll(): array
    {
        $rows = [];
        foreach (Database::all($this->pdo, 'SELECT id, slug, name, sort, archived_at FROM product_categories WHERE deleted_at IS NULL ORDER BY sort, id FOR UPDATE') as $r) {
            $rows[(int) $r['id']] = $r;
        }

        return $rows;
    }

    /**
     * @param array<int, array<string, mixed>> $rows
     * @return array<string, mixed>
     */
    private function find(array $rows, int $id): array
    {
        return $rows[$id] ?? throw new ApiError(404, 'not_found', 'Kategorie nenalezena. Možná ji už smazal někdo jiný. Obnovte stránku.');
    }

    /** @param array<int, array<string, mixed>> $rows */
    private function nextSort(array $rows): int
    {
        $sorts = array_map(static fn(array $r): int => (int) $r['sort'], array_filter($rows, static fn(array $r): bool => $r['archived_at'] === null));

        return ($sorts === [] ? 0 : max($sorts)) + 1;
    }

    /** @param array<int, array<string, mixed>> $rows */
    private function validName(mixed $value, array $rows, ?int $exceptId): string
    {
        $name = is_string($value) ? trim(preg_replace('/\s+/u', ' ', $value) ?? '') : '';
        if (mb_strlen($name) < self::NAME_MIN || mb_strlen($name) > self::NAME_MAX) {
            throw ApiError::validation(['name' => 'Vyplňte název kategorie (2 až 64 znaků).']);
        }
        foreach ($rows as $id => $r) {
            if ($id !== $exceptId && self::nameKey((string) $r['name']) === self::nameKey($name)) {
                $archived = $r['archived_at'] !== null;
                throw new ApiError(
                    422,
                    'validation_failed',
                    'Zkontrolujte zvýrazněná pole.',
                    ['name' => $archived
                        ? "Kategorie „{$r['name']}“ je v archivu. Obnovte ji, nebo zvolte jiný název."
                        : "Kategorie s názvem „{$r['name']}“ už existuje. Zvolte jiný název."],
                    ['conflict' => ['id' => $id, 'name' => $r['name'], 'archived' => $archived]],
                );
            }
        }

        return $name;
    }

    /**
     * Given address: must be valid and free. Missing/empty: made from the name, with «-2», «-3» …
     * when taken.
     *
     * @param array<int, array<string, mixed>> $rows
     */
    private function validSlug(mixed $value, string $name, array $rows, ?int $exceptId): string
    {
        $taken = [];
        foreach ($rows as $id => $r) {
            if ($id !== $exceptId) {
                $taken[(string) $r['slug']] = true;
            }
        }
        if (is_string($value) && trim($value) !== '') {
            $slug = trim($value);
            if (strlen($slug) > self::SLUG_MAX || preg_match(self::SLUG_PATTERN, $slug) !== 1) {
                throw ApiError::validation(['slug' => 'Adresa smí mít jen malá písmena bez diakritiky, číslice a pomlčky (nejvýš 32 znaků).']);
            }
            if (isset($taken[$slug])) {
                throw ApiError::validation(['slug' => 'Tuhle adresu už má jiná kategorie. Zvolte jinou.']);
            }

            return $slug;
        }
        if ($value !== null && !is_string($value)) {
            throw ApiError::validation(['slug' => 'Adresa smí mít jen malá písmena bez diakritiky, číslice a pomlčky (nejvýš 32 znaků).']);
        }
        $base = self::slugify($name);
        $base = $base === '' ? 'kategorie' : $base;
        for ($i = 1; ; $i++) {
            $suffix = $i === 1 ? '' : "-{$i}";
            $slug = rtrim(substr($base, 0, self::SLUG_MAX - strlen($suffix)), '-') . $suffix;
            if (!isset($taken[$slug])) {
                return $slug;
            }
        }
    }
}
