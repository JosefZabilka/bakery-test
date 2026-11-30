<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Support\Database;
use Slim\Psr7\Factory\ServerRequestFactory;
use Slim\Psr7\Factory\StreamFactory;
use Slim\Psr7\UploadedFile;

/** Phase 2 website API: categories, category page, product detail, search, home, admin category form. */
final class CatalogTest extends ShopTestCase
{
    private function slug(int $id): string
    {
        return (string) Database::run($this->pdo, 'SELECT slug FROM products WHERE id = ?', [$id])->fetchColumn();
    }

    /** @return array<string, mixed> */
    private function get(string $path, int $status = 200): array
    {
        $response = $this->request('GET', $path);
        self::assertSame($status, $response->getStatusCode(), (string) $response->getBody());

        return $this->json($response);
    }

    public function testCategoriesListTextsAndVisibleCounts(): void
    {
        Database::run($this->pdo, "UPDATE product_categories SET title = 'Chléb z vlastního kvasu', `lead` = 'Pečeme každé ráno.', facts_json = ?, tips_json = ? WHERE slug = 'chleb'", [
            json_encode(['18 hodin zrání', 'Bez konzervantů']), json_encode(['Chléb skladujte v plátěném sáčku.']),
        ]);
        $categories = $this->get('/api/v1/public/categories')['categories'];
        self::assertSame(['chleb', 'pecivo', 'vanocka'], array_column($categories, 'slug'));
        self::assertSame([1, 1, 1], array_column($categories, 'productCount'), 'hidden products are not counted');
        self::assertSame('Chléb z vlastního kvasu', $categories[0]['title']);
        self::assertSame(['18 hodin zrání', 'Bez konzervantů'], $categories[0]['facts']);
        self::assertSame(['Chléb skladujte v plátěném sáčku.'], $categories[0]['tips']);
        self::assertSame([], $categories[1]['facts']);
    }

    public function testCategoryPageForNextBookableDayWithNextAvailableAndEmptyState(): void
    {
        $page = $this->get('/api/v1/public/categories/chleb');
        self::assertSame(self::SAT, $page['date']);
        self::assertTrue($page['bookable']);
        self::assertSame(['Kváskový chléb'], array_column($page['products'], 'name'));
        self::assertNull($page['products'][0]['nextAvailable']);
        self::assertFalse($page['empty']);
        self::assertSame(['pecivo', 'vanocka'], array_column($page['others'], 'slug'));
        self::assertSame(3, $page['offerCount']);

        // Sold out on Saturday → "Znovu v ne 29. 11."
        $this->reserve(['items' => [['productId' => $this->bread, 'qty' => 5]]]);
        $sold = $this->get('/api/v1/public/categories/chleb?date=' . self::SAT)['products'][0];
        self::assertSame(['sold_out', 0, '2026-11-29'], [$sold['availability'], $sold['remaining'], $sold['nextAvailable']]);

        // Vánočka is baked Fri + Sat only: not on Monday, next on Friday 4. 12.
        $monday = $this->get('/api/v1/public/categories/vanocka?date=2026-11-30');
        self::assertSame(['not_baked', '2026-12-04'], [$monday['products'][0]['availability'], $monday['products'][0]['nextAvailable']]);
        self::assertFalse($monday['empty']);

        Database::run($this->pdo, 'DELETE FROM product_baking_days WHERE product_id = ?', [$this->vanocka]);
        self::assertTrue($this->get('/api/v1/public/categories/vanocka')['empty'], 'W-M52 Vánočky teď nepečeme');

        self::assertSame('not_found', $this->get('/api/v1/public/categories/nic', 404)['error']['code']);
        self::assertSame(422, $this->request('GET', '/api/v1/public/categories/chleb?date=zitra')->getStatusCode());
    }

    public function testProductDetailDayTabsAndNextFreeDay(): void
    {
        $this->login();
        $this->request('PATCH', "/api/v1/admin/products/{$this->bread}", ['allergens' => [7, 1, 7]]);
        $this->cookies = [];

        $page = $this->get('/api/v1/public/products/' . $this->slug($this->bread));
        self::assertSame('Kváskový chléb', $page['product']['name']);
        self::assertSame([['code' => 1, 'name' => 'Obiloviny obsahující lepek'], ['code' => 7, 'name' => 'Mléko']], $page['product']['allergens']);
        self::assertSame([], $page['product']['photos']);
        self::assertSame(['slug' => 'chleb', 'name' => 'Chléb'], $page['category']);
        self::assertSame([self::SAT, self::SAT, false], [$page['requestedDate'], $page['selectedDate'], $page['movedToNextFreeDay']]);
        self::assertCount(7, $page['days']);
        self::assertSame(['date' => self::SAT, 'weekday' => 6, 'bookable' => true, 'availability' => 'last', 'remaining' => 5], $page['days'][0]);
        self::assertSame(['Rohlík', 'Vánočka'], array_column($page['related'], 'name'), 'no hidden product, not itself');

        // Sold out on Saturday → Sunday is pre-selected (W-M19).
        $this->reserve(['items' => [['productId' => $this->bread, 'qty' => 5]]]);
        $moved = $this->get('/api/v1/public/products/' . $this->slug($this->bread) . '?date=' . self::SAT);
        self::assertSame(['2026-11-29', true], [$moved['selectedDate'], $moved['movedToNextFreeDay']]);
        self::assertSame('sold_out', $moved['days'][0]['availability']);
        self::assertSame(5, $moved['product']['remaining']);

        // Vánočka asked for Monday → Friday 4. 12.; a past day is not bookable.
        self::assertSame('2026-12-04', $this->get('/api/v1/public/products/' . $this->slug($this->vanocka) . '?date=2026-11-30')['selectedDate']);

        self::assertSame('not_found', $this->get('/api/v1/public/products/' . $this->slug($this->hidden), 404)['error']['code']);
        self::assertSame(404, $this->request('GET', '/api/v1/public/products/neexistuje')->getStatusCode());
    }

    public function testPhotoAltGalleryThumbsAndCategoryTile(): void
    {
        $variants = '{"widths":[160,400,668],"formats":["avif","webp","jpg"],"ratio":[4,5]}';
        $gallery = json_encode([['path' => 'mock/v2/k-2', 'variants' => ['widths' => [160, 400, 668], 'formats' => ['jpg'], 'ratio' => [4, 5]], 'alt' => 'Kváskový chléb: krajíce']], JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
        Database::run($this->pdo, 'UPDATE products SET photo_path = ?, photo_variants = ?, photo_alt = ?, gallery = ? WHERE id = ?', ['mock/v2/k', $variants, 'Kváskový chléb: bochník', $gallery, $this->bread]);
        Database::run($this->pdo, "UPDATE product_categories SET photo_path = 'mock/v2/kategorie-chleb-4x3', photo_variants = ?, photo_alt = 'Pekař s chlebem',
            tile_photo_path = 'mock/v2/kategorie-chleb-4x5', tile_photo_variants = ? WHERE slug = 'chleb'", ['{"widths":[160,640,1137],"formats":["jpg"],"ratio":[4,3]}', $variants]);

        $page = $this->get('/api/v1/public/products/' . $this->slug($this->bread));
        self::assertSame(['Kváskový chléb: bochník', 'Kváskový chléb: krajíce'], array_column($page['product']['photos'], 'alt'), 'main photo first, then the gallery');
        self::assertSame([668, 835], [$page['product']['photos'][0]['width'], $page['product']['photos'][0]['height']]);
        self::assertSame('/media/mock/v2/k-160.webp', $page['product']['photo']['thumb']);
        self::assertSame('/media/mock/v2/k-2-160.jpg', $page['product']['photos'][1]['thumb'], 'JPEG-only gallery photo keeps a JPEG thumb');

        $chleb = $this->get('/api/v1/public/categories/chleb')['category'];
        self::assertSame('Pekař s chlebem', $chleb['photo']['alt']);
        self::assertSame([1137, 853], [$chleb['photo']['width'], $chleb['photo']['height']]);
        self::assertSame('/media/mock/v2/kategorie-chleb-4x5-400.jpg', explode(' ', $chleb['tilePhoto']['sources']['jpg'])[2] ?? null);
        $home = array_column($this->get('/api/v1/public/home')['categories'], null, 'slug');
        self::assertSame('/media/mock/v2/kategorie-chleb-4x5-668.jpg', $home['chleb']['tilePhoto']['src']);

        // Once the bakery uploads its own category photo, the demo tile goes (tiles use the new photo).
        Database::run($this->pdo, "UPDATE product_categories SET photo_path = 'categories/1-abcd', photo_variants = NULL WHERE slug = 'chleb'");
        self::assertNull($this->get('/api/v1/public/categories/chleb')['category']['tilePhoto']);
    }

    public function testSearchIgnoresDiacriticsAndCaseAndRanksNameMatchesFirst(): void
    {
        self::assertSame(['Kváskový chléb'], array_column($this->get('/api/v1/public/search?q=kvaskovy')['results'], 'name'));
        self::assertSame(['Rohlík'], array_column($this->get('/api/v1/public/search?q=ROHLIK')['results'], 'name'));
        self::assertSame(['Vánočka'], array_column($this->get('/api/v1/public/search?q=' . rawurlencode('VÁNOČ'))['results'], 'name'));
        self::assertSame(['Vánočka'], array_column($this->get('/api/v1/public/search?q=vanocka')['results'], 'name'), 'háček ignored too (č = c)');
        self::assertSame(['Kváskový chléb'], array_column($this->get('/api/v1/public/search?q=' . rawurlencode('chleb  kvas'))['results'], 'name'), 'every word must match');

        // Name prefix beats category order; the category name matches too.
        $this->product(2, 'Chléb toustový', 45, null, [1, 2, 3, 4, 5, 6, 7]);
        $chleb = $this->get('/api/v1/public/search?q=chleb');
        self::assertSame(['Chléb toustový', 'Kváskový chléb'], array_column($chleb['results'], 'name'));
        self::assertSame([self::SAT, 2, false], [$chleb['date'], $chleb['total'], $chleb['tooShort']]);
        Database::run($this->pdo, "UPDATE products SET description = 'Pletená ze šesti pramenů' WHERE id = ?", [$this->vanocka]);
        self::assertSame(['Vánočka'], array_column($this->get('/api/v1/public/search?q=pramenu')['results'], 'name'), 'description matches');

        // Stock of the asked day.
        $this->reserve(['items' => [['productId' => $this->bread, 'qty' => 5]]]);
        self::assertSame('sold_out', $this->get('/api/v1/public/search?q=kvas&date=' . self::SAT)['results'][0]['availability']);

        $none = $this->get('/api/v1/public/search?q=' . rawurlencode('skrytý'));
        self::assertSame([], $none['results'], 'hidden products are never found');
        self::assertNotEmpty($none['alternatives']);
        self::assertSame([], $this->get('/api/v1/public/search?q=' . rawurlencode('%'))['results']);
        self::assertSame([], $this->get('/api/v1/public/search?q=' . rawurlencode('_%_'))['results'], 'LIKE wildcards are literal');
        $short = $this->get('/api/v1/public/search?q=r');
        self::assertSame([true, []], [$short['tooShort'], $short['results']]);
        self::assertTrue($this->get('/api/v1/public/search')['tooShort']);
    }

    public function testHomeShopStatusFeaturedAndInStore(): void
    {
        $home = $this->get('/api/v1/public/home');
        self::assertSame(['open' => true, 'closesAt' => '18:00', 'nextOpen' => null], $home['status'], 'Fri 11:00');
        self::assertSame(['chleb', 'pecivo', 'vanocka'], array_column($home['categories'], 'slug'));
        self::assertSame(['Kváskový chléb', 'Rohlík', 'Vánočka'], array_column($home['featured'], 'name'), 'none featured → first offered');
        self::assertSame('Káva s sebou', $home['inStoreAlso'][0]);
        self::assertSame('Pekárna U Lípy', $home['shop']['shopName']);

        Database::run($this->pdo, 'UPDATE products SET featured = 1 WHERE id IN (?, ?)', [$this->vanocka, $this->hidden]);
        Database::run($this->pdo, "INSERT INTO settings (`key`, `value`) VALUES ('home_in_store_also', ?)", [json_encode(['Káva'])]);
        $this->setClockPrague('2026-11-27 19:30');
        $closed = $this->get('/api/v1/public/home');
        self::assertSame(['Vánočka'], array_column($closed['featured'], 'name'));
        self::assertSame(['Káva'], $closed['inStoreAlso']);
        self::assertSame(['open' => false, 'closesAt' => null, 'nextOpen' => ['date' => self::SAT, 'weekday' => 6, 'time' => '07:00']], $closed['status']);

        Database::run($this->pdo, "INSERT INTO closed_days (date, note) VALUES (?, 'Inventura')", [self::SAT]);
        $this->setClockPrague('2026-11-27 06:00');
        self::assertSame(['date' => '2026-11-27', 'weekday' => 5, 'time' => '07:00'], $this->get('/api/v1/public/home')['status']['nextOpen']);
        $this->setClockPrague('2026-11-27 18:00');
        self::assertSame('2026-11-29', $this->get('/api/v1/public/home')['status']['nextOpen']['date'], 'closed day skipped');
    }

    public function testAdminCategoryFormValidationAuditAndPermission(): void
    {
        self::assertSame(401, $this->request('GET', '/api/v1/admin/categories/1')->getStatusCode());
        $this->login();
        self::assertSame(['chleb', 'pecivo', 'vanocka'], array_column($this->get('/api/v1/admin/categories')['categories'], 'slug'));
        self::assertSame('Chléb', $this->get('/api/v1/admin/categories/1')['category']['name']);
        self::assertSame(404, $this->request('GET', '/api/v1/admin/categories/99')->getStatusCode());

        $bad = $this->request('PUT', '/api/v1/admin/categories/1', [
            'name' => 'X', 'title' => str_repeat('a', 121), 'lead' => 5, 'facts' => ['', 'ok'], 'tips' => array_fill(0, 6, 'tip'),
        ]);
        self::assertSame(422, $bad->getStatusCode());
        self::assertSame(['name', 'title', 'lead', 'facts', 'tips'], array_keys($this->json($bad)['error']['fields']));

        $saved = $this->request('PUT', '/api/v1/admin/categories/1', [
            'title' => '  Chléb   z vlastního kvasu ', 'lead' => 'Pečeme každé ráno.', 'facts' => ['18 hodin zrání', 'Žitný kvas'], 'tips' => ['Skladujte v plátně.'],
        ]);
        self::assertSame(200, $saved->getStatusCode(), (string) $saved->getBody());
        $category = $this->json($saved)['category'];
        self::assertSame(['Chléb', 'Chléb z vlastního kvasu', ['18 hodin zrání', 'Žitný kvas']], [$category['name'], $category['title'], $category['facts']]);
        self::assertSame(1, $this->countRows("SELECT COUNT(*) FROM audit_log WHERE action = 'category.update' AND entity_id = '1'"));
        $this->request('PUT', '/api/v1/admin/categories/1', ['lead' => null, 'facts' => []]);
        $public = $this->get('/api/v1/public/categories/chleb')['category'];
        self::assertSame([null, [], ['Skladujte v plátně.']], [$public['lead'], $public['facts'], $public['tips']], 'missing keys stay');

        // Web texts are the owner's (web.manage): a shop manager may not change them.
        $this->request('POST', '/api/v1/admin/auth/logout');
        $this->createStaff('vedouci@test.cz', 'vedouci-heslo-123', 'vedouci');
        $this->cookies = [];
        $this->login('vedouci@test.cz', 'vedouci-heslo-123');
        self::assertSame(403, $this->request('PUT', '/api/v1/admin/categories/1', ['lead' => 'Ne'])->getStatusCode());
        // The list itself is shared with Produkty › Kategorie (products.manage, T-1193).
        self::assertSame(200, $this->request('GET', '/api/v1/admin/categories')->getStatusCode());
    }

    public function testAdminCategoryPhotoUpload(): void
    {
        $this->login();
        $img = imagecreatetruecolor(1600, 1200);
        $file = (string) tempnam(sys_get_temp_dir(), 'img');
        imagejpeg($img, $file, 90);
        $this->request('GET', '/api/v1/csrf');
        $request = (new ServerRequestFactory())->createServerRequest('POST', 'http://localhost/api/v1/admin/categories/2/photo', ['REMOTE_ADDR' => '10.0.0.1'])
            ->withCookieParams($this->cookies)
            ->withHeader('X-CSRF-Token', $this->cookies['bakery_csrf'])
            ->withUploadedFiles(['photo' => new UploadedFile((new StreamFactory())->createStreamFromFile($file), 'foto.jpg', 'image/jpeg', (int) filesize($file), UPLOAD_ERR_OK)]);
        $response = $this->app->handle($request);
        self::assertSame(200, $response->getStatusCode(), (string) $response->getBody());
        $photo = $this->json($response)['category']['photo'];
        self::assertMatchesRegularExpression('#^/media/categories/2-[0-9a-f]{8}-1200\.jpg$#', $photo['src']);
        self::assertFileExists($this->config()->get('MEDIA_DIR') . substr($photo['src'], strlen('/media')));
        self::assertSame($photo['src'], $this->get('/api/v1/public/categories/pecivo')['category']['photo']['src']);
        self::assertSame(1, $this->countRows("SELECT COUNT(*) FROM audit_log WHERE action = 'category.photo'"));
    }

    public function testAdminProductFeaturedAndAllergensValidation(): void
    {
        $this->login();
        $bad = $this->request('PATCH', "/api/v1/admin/products/{$this->roll}", ['allergens' => [15], 'featured' => 'ano']);
        self::assertSame(['featured', 'allergens'], array_keys($this->json($bad)['error']['fields']));
        $ok = $this->json($this->request('PATCH', "/api/v1/admin/products/{$this->roll}", ['allergens' => [], 'featured' => true]))['product'];
        self::assertSame([[], true], [$ok['allergens'], $ok['featured']], '[] = contains none');
        self::assertNull($this->json($this->request('PATCH', "/api/v1/admin/products/{$this->roll}", ['allergens' => null]))['product']['allergens']);
        $created = $this->json($this->request('POST', '/api/v1/admin/products', ['name' => 'Sezamka', 'category' => 'pecivo', 'priceCzk' => 12, 'allergens' => [11, 1], 'featured' => true]))['product'];
        self::assertSame([[1, 11], true], [$created['allergens'], $created['featured']]);
    }
}
