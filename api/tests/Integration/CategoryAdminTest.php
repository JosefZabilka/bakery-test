<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Catalog\CategoryService;
use Bakery\Support\Database;

/** Produkty › Kategorie (T-1193): create, rename, reorder, archive/restore, delete, and what the website shows. */
final class CategoryAdminTest extends ShopTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        $this->login();
    }

    /**
     * @param array<string, mixed>|null $body
     * @return array<string, mixed>
     */
    private function call(string $method, string $path, ?array $body = null, int $status = 200): array
    {
        $response = $this->request($method, '/api/v1' . $path, $body);
        self::assertSame($status, $response->getStatusCode(), (string) $response->getBody());

        return $this->json($response);
    }

    /** @return list<string> */
    private function publicSlugs(): array
    {
        return array_column($this->call('GET', '/public/categories')['categories'], 'slug');
    }

    public function testCreateMakesSlugAndShowsOnTheWebWithItsFirstVisibleProduct(): void
    {
        $created = $this->call('POST', '/admin/categories', ['name' => '  Velikonoční   pečivo '], 201)['category'];
        self::assertSame(['Velikonoční pečivo', 'velikonocni-pecivo', 3, 0, 0, false, null], [
            $created['name'], $created['slug'], $created['sort'], $created['productCount'], $created['productTotal'], $created['onWeb'], $created['archivedAt'],
        ]);
        self::assertSame(1, $this->countRows("SELECT COUNT(*) FROM audit_log WHERE action = 'category.create'"));
        self::assertNotContains('velikonocni-pecivo', $this->publicSlugs(), 'empty categories stay off the website');
        self::assertSame(404, $this->request('GET', '/api/v1/public/categories/velikonocni-pecivo')->getStatusCode());

        $hidden = $this->product((int) $created['id'], 'Mazanec', 59, null, [1, 2, 3, 4, 5, 6, 7], false);
        self::assertNotContains('velikonocni-pecivo', $this->publicSlugs(), 'a hidden product does not count');
        Database::run($this->pdo, 'UPDATE products SET visible_on_web = 1 WHERE id = ?', [$hidden]);
        self::assertSame(['chleb', 'pecivo', 'vanocka', 'velikonocni-pecivo'], $this->publicSlugs());
        self::assertSame('Mazanec', $this->call('GET', '/public/categories/velikonocni-pecivo')['products'][0]['name']);

        // Same name again: «-2» is only for the address of a different name that makes the same slug.
        $twin = $this->call('POST', '/admin/categories', ['name' => 'Velikonocni pecivo!'], 201)['category'];
        self::assertSame('velikonocni-pecivo-2', $twin['slug']);
        $own = $this->call('POST', '/admin/categories', ['name' => 'Sladké', 'slug' => 'sladke-dobroty'], 201)['category'];
        self::assertSame('sladke-dobroty', $own['slug']);
    }

    public function testNameAndSlugValidation(): void
    {
        $short = $this->call('POST', '/admin/categories', ['name' => ' X '], 422)['error'];
        self::assertSame('Vyplňte název kategorie (2 až 64 znaků).', $short['fields']['name']);
        self::assertArrayHasKey('name', $this->call('POST', '/admin/categories', ['name' => str_repeat('a', 65)], 422)['error']['fields']);
        self::assertArrayHasKey('name', $this->call('POST', '/admin/categories', [], 422)['error']['fields']);

        $dup = $this->call('POST', '/admin/categories', ['name' => 'CHLÉB'], 422)['error'];
        self::assertSame('Kategorie s názvem „Chléb“ už existuje. Zvolte jiný název.', $dup['fields']['name']);
        self::assertSame(['id' => 1, 'name' => 'Chléb', 'archived' => false], $dup['conflict']);

        $this->call('POST', '/admin/categories/3/archive');
        $archived = $this->call('POST', '/admin/categories', ['name' => 'vánočka'], 422)['error'];
        self::assertSame('Kategorie „Vánočka“ je v archivu. Obnovte ji, nebo zvolte jiný název.', $archived['fields']['name']);
        self::assertTrue($archived['conflict']['archived']);

        foreach (['Bad Slug', 'a--b', '-a', str_repeat('a', 33), 'čaj'] as $bad) {
            self::assertArrayHasKey('slug', $this->call('POST', '/admin/categories', ['name' => 'Koláče', 'slug' => $bad], 422)['error']['fields'], $bad);
        }
        self::assertSame('Tuhle adresu už má jiná kategorie. Zvolte jinou.', $this->call('POST', '/admin/categories', ['name' => 'Koláče', 'slug' => 'pecivo'], 422)['error']['fields']['slug']);
        self::assertSame(0, $this->countRows("SELECT COUNT(*) FROM product_categories WHERE name = 'Koláče'"));

        // Rename: own name in another case is fine, another category's name is not; slug stays unless sent.
        $renamed = $this->call('PATCH', '/admin/categories/1', ['name' => 'CHLÉB']);
        self::assertSame(['CHLÉB', 'chleb'], [$renamed['category']['name'], $renamed['category']['slug']]);
        self::assertArrayHasKey('name', $this->call('PATCH', '/admin/categories/1', ['name' => 'pečivo'], 422)['error']['fields']);
        $moved = $this->call('PATCH', '/admin/categories/1', ['name' => 'Chléb', 'slug' => 'chleba'])['category'];
        self::assertSame('chleba', $moved['slug']);
        self::assertSame(200, $this->request('GET', '/api/v1/public/categories/chleba')->getStatusCode());
        self::assertSame(404, $this->request('GET', '/api/v1/public/categories/chleb')->getStatusCode());
        self::assertSame(2, $this->countRows("SELECT COUNT(*) FROM audit_log WHERE action = 'category.rename'"));
        self::assertSame(404, $this->request('PATCH', '/api/v1/admin/categories/99', ['name' => 'Nic'])->getStatusCode());
    }

    public function testSlugify(): void
    {
        self::assertSame('zitny-chleb-kvasek', CategoryService::slugify(' Žitný chléb & kvásek '));
        self::assertSame(32, strlen(CategoryService::slugify(str_repeat('ab ', 30))));
        self::assertStringEndsNotWith('-', CategoryService::slugify(str_repeat('abcd ', 10)));
    }

    public function testReorderChangesTheWebsiteOrderAndRefusesAStaleList(): void
    {
        $list = $this->call('PUT', '/admin/categories/order', ['ids' => [3, 1, 2]])['categories'];
        self::assertSame([3, 1, 2], array_column($list, 'id'));
        self::assertSame(['vanocka', 'chleb', 'pecivo'], $this->publicSlugs());
        self::assertSame('vanocka', $this->call('GET', '/public/products?date=' . self::SAT)['products'][0]['category']['slug']);

        self::assertSame('stale_order', $this->call('PUT', '/admin/categories/order', ['ids' => [1, 2]], 409)['error']['code']);
        self::assertSame('stale_order', $this->call('PUT', '/admin/categories/order', ['ids' => [1, 2, 3, 3]], 409)['error']['code']);
        self::assertArrayHasKey('ids', $this->call('PUT', '/admin/categories/order', ['ids' => ['1', 2, 3]], 422)['error']['fields']);
        self::assertSame(1, $this->countRows("SELECT COUNT(*) FROM audit_log WHERE action = 'category.reorder'"));
    }

    public function testArchiveHidesTheCategoryAndItsProductsAndRestoreAddsItAtTheEnd(): void
    {
        $bread = (string) Database::run($this->pdo, 'SELECT slug FROM products WHERE id = ?', [$this->bread])->fetchColumn();
        $archived = $this->call('POST', '/admin/categories/1/archive')['category'];
        self::assertNotNull($archived['archivedAt']);
        self::assertFalse($archived['onWeb']);
        self::assertSame(1, $archived['productTotal'], 'products stay in the category');

        self::assertSame(['pecivo', 'vanocka'], $this->publicSlugs());
        self::assertSame(404, $this->request('GET', '/api/v1/public/categories/chleb')->getStatusCode());
        self::assertSame(404, $this->request('GET', '/api/v1/public/products/' . $bread)->getStatusCode());
        self::assertNotContains('chleb', array_column(array_column($this->call('GET', '/public/products?date=' . self::SAT)['products'], 'category'), 'slug'));
        self::assertSame([], $this->call('GET', '/public/search?q=chleb')['results']);
        self::assertNotSame(201, $this->submit()->getStatusCode(), 'a product of an archived category cannot be reserved');

        // Admin keeps it, after the active ones; the product list marks it.
        self::assertSame([2, 3, 1], array_column($this->call('GET', '/admin/categories')['categories'], 'id'));
        $filters = $this->call('GET', '/admin/products')['categories'];
        self::assertSame(['pecivo', 'vanocka', 'chleb'], array_column($filters, 'slug'));
        self::assertSame([false, false, true], array_column($filters, 'archived'));
        self::assertSame('stale_order', $this->call('PUT', '/admin/categories/order', ['ids' => [1, 2, 3]], 409)['error']['code'], 'archived ones are not ordered');

        $this->call('POST', '/admin/categories/1/archive'); // idempotent
        self::assertSame(1, $this->countRows("SELECT COUNT(*) FROM audit_log WHERE action = 'category.archive'"));
        $restored = $this->call('POST', '/admin/categories/1/restore')['category'];
        self::assertSame([null, true], [$restored['archivedAt'], $restored['onWeb']]);
        self::assertSame(['pecivo', 'vanocka', 'chleb'], $this->publicSlugs());
        self::assertSame(201, $this->submit()->getStatusCode());
    }

    public function testDeleteIsRefusedWhileProductsAreInsideUnlessMovedOrDeleted(): void
    {
        $refused = $this->call('DELETE', '/admin/categories/2', null, 409)['error'];
        self::assertSame(['category_not_empty', 2], [$refused['code'], $refused['productCount']]);
        self::assertSame('Kategorii „Pečivo“ nejde smazat, protože jsou v ní produkty (2). Přesuňte je nejdřív do jiné kategorie.', $refused['message']);
        self::assertArrayHasKey('moveTo', $this->call('DELETE', '/admin/categories/2', ['products' => 'move', 'moveTo' => 2], 422)['error']['fields']);
        self::assertArrayHasKey('moveTo', $this->call('DELETE', '/admin/categories/2', ['products' => 'move', 'moveTo' => 99], 422)['error']['fields']);
        $this->call('POST', '/admin/categories/3/archive');
        self::assertArrayHasKey('moveTo', $this->call('DELETE', '/admin/categories/2', ['products' => 'move', 'moveTo' => 3], 422)['error']['fields'], 'only to an active category');
        self::assertSame(0, $this->countRows('SELECT COUNT(*) FROM product_categories WHERE deleted_at IS NOT NULL'));

        // A deleted product moves along, so it can still be restored.
        $old = $this->product(2, 'Starý rohlík', 4, null, [1]);
        Database::run($this->pdo, 'UPDATE products SET deleted_at = UTC_TIMESTAMP() WHERE id = ?', [$old]);
        $moved = $this->call('DELETE', '/admin/categories/2', ['products' => 'move', 'moveTo' => 1]);
        self::assertSame([2, 2, 1, 3], [$moved['deleted'], $moved['products'], $moved['movedTo']['id'], $moved['movedTo']['productTotal']]);
        self::assertSame(4, $this->countRows('SELECT COUNT(*) FROM products WHERE category_id = 1'));
        self::assertSame(['chleb'], $this->publicSlugs());
        self::assertSame([1, 3], array_column($this->call('GET', '/admin/categories')['categories'], 'id'));
        self::assertSame(200, $this->request('POST', "/api/v1/admin/products/{$old}/restore")->getStatusCode());
        self::assertSame(404, $this->request('DELETE', '/api/v1/admin/categories/2')->getStatusCode());

        // Name and address of a deleted category are free again.
        $again = $this->call('POST', '/admin/categories', ['name' => 'Pečivo'], 201)['category'];
        self::assertSame('pecivo', $again['slug']);
        self::assertSame('~2', Database::run($this->pdo, 'SELECT slug FROM product_categories WHERE id = 2')->fetchColumn());

        // «Smazat i produkty»: they are deleted like in Produkty; reservations keep them.
        $this->call('POST', '/admin/categories/3/restore');
        $deleted = $this->call('DELETE', '/admin/categories/3', ['products' => 'delete']);
        self::assertSame([1, null], [$deleted['products'], $deleted['movedTo']]);
        self::assertNotNull(Database::run($this->pdo, 'SELECT deleted_at FROM products WHERE id = ?', [$this->vanocka])->fetchColumn());
        $restore = $this->request('POST', "/api/v1/admin/products/{$this->vanocka}/restore");
        self::assertSame(409, $restore->getStatusCode());
        self::assertSame('category_deleted', $this->json($restore)['error']['code']);
        self::assertSame('Vyberte kategorii.', $this->call('POST', '/admin/products', ['name' => 'Nový', 'category' => '~3', 'priceCzk' => 10], 422)['error']['fields']['category']);

        // Empty category: no body needed.
        $empty = $this->call('POST', '/admin/categories', ['name' => 'Prázdná'], 201)['category'];
        self::assertSame(0, $this->call('DELETE', '/admin/categories/' . $empty['id'])['products']);
        self::assertSame(3, $this->countRows("SELECT COUNT(*) FROM audit_log WHERE action = 'category.delete'"));
    }

    public function testPermissions(): void
    {
        $this->request('POST', '/api/v1/admin/auth/logout');
        $this->cookies = [];
        // Vedoucí prodejny manages products, so also their categories; web texts stay the owner's.
        $this->createStaff('vedouci@test.cz', 'vedouci-heslo-123', 'vedouci');
        $this->login('vedouci@test.cz', 'vedouci-heslo-123');
        self::assertCount(3, $this->call('GET', '/admin/categories')['categories']);
        $this->call('POST', '/admin/categories', ['name' => 'Koláče'], 201);
        $this->call('PUT', '/admin/categories/order', ['ids' => [4, 1, 2, 3]]);
        self::assertSame(403, $this->request('PUT', '/api/v1/admin/categories/1', ['lead' => 'Ne'])->getStatusCode());

        $this->request('POST', '/api/v1/admin/auth/logout');
        $this->cookies = [];
        $this->createStaff('prodavac@test.cz', 'prodavac-heslo-123', 'prodavac');
        $this->login('prodavac@test.cz', 'prodavac-heslo-123');
        self::assertSame(403, $this->request('GET', '/api/v1/admin/categories')->getStatusCode());
        self::assertSame(403, $this->request('POST', '/api/v1/admin/categories', ['name' => 'Ne'])->getStatusCode());
        self::assertSame(403, $this->request('PATCH', '/api/v1/admin/categories/1', ['name' => 'Ne'])->getStatusCode());
        self::assertSame(403, $this->request('PUT', '/api/v1/admin/categories/order', ['ids' => [1, 2, 3, 4]])->getStatusCode());
        self::assertSame(403, $this->request('POST', '/api/v1/admin/categories/1/archive')->getStatusCode());
        self::assertSame(403, $this->request('DELETE', '/api/v1/admin/categories/4')->getStatusCode());
    }
}
