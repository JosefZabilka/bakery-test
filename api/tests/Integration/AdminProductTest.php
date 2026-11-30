<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Support\Database;
use Slim\Psr7\Factory\ServerRequestFactory;
use Slim\Psr7\Factory\StreamFactory;
use Slim\Psr7\UploadedFile;

final class AdminProductTest extends ShopTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        $this->login();
    }

    public function testCreateValidateUpdateAndAudit(): void
    {
        $bad = $this->request('POST', '/api/v1/admin/products', ['name' => 'X', 'category' => 'nic', 'priceCzk' => 0, 'dailyLimit' => -1, 'bakingDays' => [8]]);
        self::assertSame(422, $bad->getStatusCode());
        self::assertSame(['name', 'category', 'priceCzk', 'dailyLimit', 'bakingDays'], array_keys($this->json($bad)['error']['fields']));

        $created = $this->request('POST', '/api/v1/admin/products', ['name' => 'Žitný chléb', 'category' => 'chleb', 'priceCzk' => 79, 'dailyLimit' => null, 'bakingDays' => [5, 6]]);
        self::assertSame(201, $created->getStatusCode(), (string) $created->getBody());
        $p = $this->json($created)['product'];
        self::assertSame('zitny-chleb', $p['slug']);
        self::assertNull($p['dailyLimit']);
        self::assertSame([5, 6], $p['bakingDays']);
        self::assertTrue($p['bakesToday'], 'Friday');

        $updated = $this->json($this->request('PATCH', "/api/v1/admin/products/{$p['id']}", ['visibleOnWeb' => false, 'priceCzk' => 85]))['product'];
        self::assertFalse($updated['visibleOnWeb']);
        self::assertSame(85, $updated['priceCzk']);
        self::assertSame(2, $this->countRows("SELECT COUNT(*) FROM audit_log WHERE entity_type = 'product' AND entity_id = '{$p['id']}'"));

        $alt = $this->json($this->request('PATCH', "/api/v1/admin/products/{$p['id']}", ['photoAlt' => '  Žitný   chléb na prkénku ']));
        self::assertSame('Žitný chléb na prkénku', Database::run($this->pdo, 'SELECT photo_alt FROM products WHERE id = ?', [$p['id']])->fetchColumn(), (string) json_encode($alt));
        $long = $this->request('PATCH', "/api/v1/admin/products/{$p['id']}", ['photoAlt' => str_repeat('a', 201)]);
        self::assertSame(['photoAlt' => 'Popis fotky může mít nejvýš 200 znaků.'], $this->json($long)['error']['fields']);
        $this->request('PATCH', "/api/v1/admin/products/{$p['id']}", ['photoAlt' => '']);
        self::assertNull(Database::run($this->pdo, 'SELECT photo_alt FROM products WHERE id = ?', [$p['id']])->fetchColumn());
        $withAlt = $this->json($this->request('POST', '/api/v1/admin/products', ['name' => 'Bageta', 'category' => 'pecivo', 'priceCzk' => 30, 'dailyLimit' => null, 'bakingDays' => [5], 'photoAlt' => 'Bageta']))['product'];
        self::assertSame('Bageta', Database::run($this->pdo, 'SELECT photo_alt FROM products WHERE id = ?', [$withAlt['id']])->fetchColumn());
        $this->request('DELETE', "/api/v1/admin/products/{$withAlt['id']}");

        $list = $this->json($this->request('GET', '/api/v1/admin/products?category=chleb'));
        self::assertSame(['Kváskový chléb', 'Žitný chléb'], array_column($list['products'], 'name'));
        self::assertSame(['chleb' => 2, 'pecivo' => 2, 'vanocka' => 1], array_column($list['categories'], 'count', 'slug'));
    }

    public function testLimitCannotGoBelowReserved(): void
    {
        $this->reserve(['items' => [['productId' => $this->bread, 'qty' => 4]]]);
        $low = $this->request('PATCH', "/api/v1/admin/products/{$this->bread}", ['dailyLimit' => 3]);
        self::assertSame(422, $low->getStatusCode());
        self::assertStringContainsString('4 ks na so 28.', $this->json($low)['error']['fields']['dailyLimit']);
        self::assertSame(200, $this->request('PATCH', "/api/v1/admin/products/{$this->bread}", ['dailyLimit' => 4])->getStatusCode());
        self::assertSame(0, $this->remaining($this->bread));

        // One-day override: more on Saturday only, never below what's reserved that day.
        self::assertSame(422, $this->request('PUT', "/api/v1/admin/products/{$this->bread}/limits/" . self::SAT, ['limit' => 2])->getStatusCode());
        $day = $this->json($this->request('PUT', "/api/v1/admin/products/{$this->bread}/limits/" . self::SAT, ['limit' => 12]))['limit'];
        self::assertSame(['limit' => 12, 'reserved' => 4, 'remaining' => 8], array_intersect_key($day, ['limit' => 0, 'reserved' => 0, 'remaining' => 0]));
        self::assertSame(8, $this->remaining($this->bread));
        self::assertSame(4, $this->remaining($this->bread, '2026-11-29'));
        // With the override in place, the default may drop below Saturday's reservations.
        self::assertSame(200, $this->request('PATCH', "/api/v1/admin/products/{$this->bread}", ['dailyLimit' => 2])->getStatusCode());
        // …but then going back to the default for Saturday would undercut them.
        self::assertSame(422, $this->request('PUT', "/api/v1/admin/products/{$this->bread}/limits/" . self::SAT, ['reset' => true])->getStatusCode());
        // A one-day override also makes a product available on a non-baking day.
        $this->request('PUT', "/api/v1/admin/products/{$this->vanocka}/limits/2026-11-30", ['limit' => 3]);
        self::assertSame(3, $this->remaining($this->vanocka, '2026-11-30'));
        self::assertSame(422, $this->request('PUT', "/api/v1/admin/products/{$this->bread}/limits/2026-11-26", ['limit' => 3])->getStatusCode());
    }

    public function testListAndDetailCarryTheDaysStock(): void
    {
        $this->reserve(['items' => [['productId' => $this->bread, 'qty' => 4]]]);
        $this->request('PUT', "/api/v1/admin/products/{$this->bread}/limits/" . self::SAT, ['limit' => 12]);

        // Default day = today (Friday): the "Dnes" badge.
        $today = $this->json($this->request('GET', '/api/v1/admin/products'));
        self::assertSame('2026-11-27', $today['date']);
        $bread = array_values(array_filter($today['products'], fn(array $p): bool => $p['id'] === $this->bread))[0];
        self::assertSame('2026-11-27', $bread['stock']['date']);
        self::assertFalse($bread['stock']['override']);

        // Saturday with the one-day override and the reservation (phone entry, E16 override).
        $sat = $this->json($this->request('GET', '/api/v1/admin/products?date=' . self::SAT));
        $bread = array_values(array_filter($sat['products'], fn(array $p): bool => $p['id'] === $this->bread))[0];
        self::assertSame(['date' => self::SAT, 'baked' => true, 'limit' => 12, 'reserved' => 4, 'remaining' => 8, 'override' => true], $bread['stock']);
        $one = $this->json($this->request('GET', "/api/v1/admin/products/{$this->bread}?date=" . self::SAT))['product'];
        self::assertSame(8, $one['stock']['remaining']);

        self::assertSame(422, $this->request('GET', '/api/v1/admin/products?date=zitra')->getStatusCode());
    }

    public function testSoftDeleteAndRestore(): void
    {
        $deleted = $this->json($this->request('DELETE', "/api/v1/admin/products/{$this->roll}"))['product'];
        self::assertNotNull($deleted['deletedAt']);
        self::assertNotContains($this->roll, array_column($this->json($this->request('GET', '/api/v1/public/products?date=' . self::SAT))['products'], 'id'));
        self::assertSame('unavailable', $this->json($this->submit(['items' => [['productId' => $this->roll, 'qty' => 1]]]))['error']['cart']['lines'][0]['issue']);
        self::assertSame([$this->roll], array_column($this->json($this->request('GET', '/api/v1/admin/products?deleted=1'))['products'], 'id'));
        self::assertSame(1, $this->countRows("SELECT COUNT(*) FROM products WHERE id = {$this->roll}"), 'row kept');

        self::assertNull($this->json($this->request('POST', "/api/v1/admin/products/{$this->roll}/restore"))['product']['deletedAt']);
        self::assertNull($this->remaining($this->roll));
    }

    public function testPhotoIsCroppedToFourThirdsAndStoredInThreeFormats(): void
    {
        $file = $this->image(1800, 1000, 'jpeg');
        $response = $this->upload($this->bread, $file);
        self::assertSame(200, $response->getStatusCode(), (string) $response->getBody());
        $photo = $this->json($response)['product']['photo'];
        self::assertSame(1200, $photo['width']);
        self::assertSame(900, $photo['height']);
        self::assertSame(['avif', 'webp', 'jpg'], array_keys($photo['sources']));
        self::assertMatchesRegularExpression('#^/media/products/\d+-[0-9a-f]{8}-1200\.jpg$#', $photo['src']);

        $dir = $this->config()->get('MEDIA_DIR');
        $path = substr($photo['src'], strlen('/media/'), -strlen('-1200.jpg'));
        foreach ([600 => 450, 1200 => 900] as $w => $h) {
            foreach (['avif', 'webp', 'jpg'] as $ext) {
                self::assertFileExists("{$dir}/{$path}-{$w}.{$ext}");
            }
            $size = getimagesize("{$dir}/{$path}-{$w}.jpg");
            self::assertSame([$w, $h], [$size[0] ?? 0, $size[1] ?? 0]);
        }

        // A new photo replaces the old files.
        $this->upload($this->bread, $this->image(1200, 1600, 'png'), ['x' => 0, 'y' => 100, 'width' => 1200, 'height' => 900]);
        self::assertFileDoesNotExist("{$dir}/{$path}-1200.jpg");
    }

    public function testPhotoValidation(): void
    {
        self::assertSame('Fotka musí mít aspoň 1200 × 900 px.', $this->json($this->upload($this->bread, $this->image(1000, 800, 'jpeg')))['error']['fields']['photo']);
        $text = tempnam(sys_get_temp_dir(), 'txt');
        file_put_contents((string) $text, 'not an image');
        self::assertSame('Nahrajte fotku ve formátu JPG nebo PNG.', $this->json($this->upload($this->bread, (string) $text))['error']['fields']['photo']);
        $crop = $this->upload($this->bread, $this->image(1600, 1200, 'jpeg'), ['x' => 0, 'y' => 0, 'width' => 1600, 'height' => 1000]);
        self::assertArrayHasKey('crop', $this->json($crop)['error']['fields']);
        self::assertNull($this->json($this->request('GET', "/api/v1/admin/products/{$this->bread}"))['product']['photo']);
    }

    /**
     * @param int<1, max> $w
     * @param int<1, max> $h
     */
    private function image(int $w, int $h, string $type): string
    {
        $img = imagecreatetruecolor($w, $h);
        imagefilledrectangle($img, 0, 0, $w, $h, (int) imagecolorallocate($img, 200, 140, 90));
        $file = (string) tempnam(sys_get_temp_dir(), 'img');
        $type === 'png' ? imagepng($img, $file) : imagejpeg($img, $file, 90);

        return $file;
    }

    /** @param array<string, int>|null $crop */
    private function upload(int $productId, string $file, ?array $crop = null): \Psr\Http\Message\ResponseInterface
    {
        $request = (new ServerRequestFactory())->createServerRequest('POST', "http://localhost/api/v1/admin/products/{$productId}/photo", ['REMOTE_ADDR' => '10.0.0.1'])
            ->withCookieParams($this->cookies)
            ->withHeader('X-CSRF-Token', $this->cookies['bakery_csrf'])
            ->withUploadedFiles(['photo' => new UploadedFile((new StreamFactory())->createStreamFromFile($file), 'foto.jpg', 'image/jpeg', (int) filesize($file), UPLOAD_ERR_OK)])
            ->withParsedBody($crop === null ? [] : ['crop' => (string) json_encode($crop)]);

        return $this->app->handle($request);
    }
}
