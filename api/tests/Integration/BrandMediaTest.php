<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Settings\BrandMedia;
use Bakery\Support\Database;
use Psr\Http\Message\ResponseInterface;
use Slim\Psr7\Factory\ServerRequestFactory;
use Slim\Psr7\Factory\StreamFactory;
use Slim\Psr7\UploadedFile;

/** «Vzhled» uploads (NS06/NS07): logo SVG/PNG with the active-content check, storefront photo. */
final class BrandMediaTest extends AdminPhase4TestCase
{
    private const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40"><path d="M0 0h100v40H0z" fill="#8C4A22"/><use href="#a"/></svg>';

    public function testSvgLogoIsStoredPublishedAndReplacedFilesGo(): void
    {
        $this->loginOwner();
        $before = (int) $this->getJson('/api/v1/public/settings')['brand']['version'];

        $first = $this->upload('logo', $this->file(self::SVG), 'logo.svg');
        self::assertSame(200, $first->getStatusCode(), (string) $first->getBody());
        $logo = $this->json($first)['values']['logo'];
        self::assertMatchesRegularExpression('#^brand/logo-[0-9a-f]{8}\.svg$#', $logo['path']);
        self::assertSame('/media/' . $logo['path'], $logo['url']);
        self::assertSame(strlen(self::SVG), $logo['bytes']);
        self::assertMatchesRegularExpression('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+0[12]:00$/', (string) $logo['uploadedAt']);
        $dir = (string) $this->config()->get('MEDIA_DIR');
        self::assertSame(self::SVG, file_get_contents($dir . '/' . $logo['path']));

        $brand = $this->getJson('/api/v1/public/settings')['brand'];
        self::assertSame(['url' => $logo['url']], $brand['logo']);
        self::assertSame($before + 1, (int) $brand['version']);
        // Decoded in PHP: no JSON functions on MySQL 5.6, and MariaDB keeps the text as written.
        $saved = array_map(
            static fn(mixed $json): mixed => json_decode((string) $json, true)['logo'] ?? null,
            Database::run($this->pdo, "SELECT after_json FROM audit_log WHERE action = 'settings.save'")->fetchAll(\PDO::FETCH_COLUMN)
        );
        self::assertSame(1, count(array_keys($saved, $logo['path'], true)));

        // A PNG replaces it; the SVG file is deleted.
        $png = $this->json($this->upload('logo', $this->png(800, 300), 'logo.png'))['values']['logo'];
        self::assertStringEndsWith('.png', $png['path']);
        self::assertFileDoesNotExist($dir . '/' . $logo['path']);
        $info = getimagesize($dir . '/' . $png['path']);
        self::assertNotFalse($info);
        self::assertSame([800, 300], [$info[0], $info[1]]);

        // Remove.
        self::assertNull($this->send('DELETE', '/api/v1/admin/settings/appearance/logo', null, 200)['values']['logo']);
        self::assertFileDoesNotExist($dir . '/' . $png['path']);
        self::assertNull($this->getJson('/api/v1/public/settings')['brand']['logo']);
    }

    public function testBigPngLogoIsScaledDown(): void
    {
        $this->loginOwner();
        $logo = $this->json($this->upload('logo', $this->png(2000, 500), 'logo.png'))['values']['logo'];
        $info = getimagesize($this->config()->get('MEDIA_DIR') . '/' . $logo['path']);
        self::assertNotFalse($info);
        self::assertSame([1024, 256], [$info[0], $info[1]]);
    }

    /** @return iterable<string, array{string}> */
    public static function unsafeSvgs(): iterable
    {
        yield 'script' => ['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'];
        yield 'handler' => ['<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><rect width="1" height="1"/></svg>'];
        yield 'js link' => ['<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><a xlink:href="javascript:alert(1)"><rect width="1" height="1"/></a></svg>'];
        yield 'external image' => ['<svg xmlns="http://www.w3.org/2000/svg"><image href="https://evil.example/x.png"/></svg>'];
        yield 'foreignObject' => ['<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject></svg>'];
        yield 'css import' => ['<svg xmlns="http://www.w3.org/2000/svg"><style>@import url(https://evil.example/a.css);</style></svg>'];
        yield 'css url' => ['<svg xmlns="http://www.w3.org/2000/svg"><rect style="fill:url(https://evil.example/a)" width="1" height="1"/></svg>'];
        yield 'entity' => ['<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg xmlns="http://www.w3.org/2000/svg"><text>&x;</text></svg>'];
    }

    /** @dataProvider unsafeSvgs */
    public function testUnsafeSvgIsRejectedAndNothingChanges(string $svg): void
    {
        $this->loginOwner();
        $response = $this->upload('logo', $this->file($svg), 'logo.svg');
        self::assertSame(422, $response->getStatusCode(), (string) $response->getBody());
        self::assertSame(BrandMedia::UNSAFE_SVG, $this->json($response)['error']['fields']['logo']);
        self::assertNull($this->getJson('/api/v1/admin/settings/appearance')['values']['logo']);
    }

    public function testSafeSvgFeaturesPass(): void
    {
        BrandMedia::assertSafeSvg('<svg xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g"/></defs><style>.a{fill:url(#g)}</style><rect class="a" fill="url(#g)" width="1" height="1"/><image href="data:image/png;base64,iVBORw0KGgo="/></svg>');
        $this->addToAssertionCount(1);
    }

    public function testLogoRules(): void
    {
        $this->loginOwner();
        $field = fn(ResponseInterface $r): string => $this->json($r)['error']['fields']['logo'];
        self::assertSame('Logo musí mít aspoň 512 px na šířku.', $field($this->upload('logo', $this->png(300, 100), 'malé.png')));
        self::assertSame('Nahrajte logo ve formátu SVG nebo PNG.', $field($this->upload('logo', $this->jpeg(800, 600), 'logo.jpg')));
        self::assertSame('Nahrajte logo ve formátu SVG nebo PNG.', $field($this->upload('logo', $this->file('hello'), 'logo.txt')));
        self::assertSame('Soubor není platné SVG. Uložte logo z grafického programu znovu, nebo nahrajte PNG.', $field($this->upload('logo', $this->file('<svg><g></svg>'), 'logo.svg')));
        self::assertSame('Logo může mít nejvýš 2 MB.', $field($this->upload('logo', $this->file('<svg xmlns="http://www.w3.org/2000/svg">' . str_repeat(' ', 2 * 1024 * 1024) . '</svg>'), 'logo.svg')));
        self::assertSame('Vyberte soubor k nahrání.', $this->json($this->upload('logo', null, ''))['error']['fields']['logo']);
    }

    public function testStorefrontPhotoUsesThePhotoPipeline(): void
    {
        $this->loginOwner();
        $dir = (string) $this->config()->get('MEDIA_DIR');
        $small = $this->upload('storefront_photo', $this->jpeg(1000, 800), 'prodejna.jpg');
        self::assertSame('Fotka musí mít aspoň 1200 × 900 px.', $this->json($small)['error']['fields']['storefront_photo']);

        $photo = $this->json($this->upload('storefront_photo', $this->jpeg(1600, 1200), 'prodejna.jpg'))['values']['storefront_photo'];
        self::assertMatchesRegularExpression('#^brand/0-[0-9a-f]{8}-1200\.jpg$#', $photo['path']);
        $base = substr($photo['path'], 0, -strlen('-1200.jpg'));
        self::assertFileExists("{$dir}/{$base}-600.jpg");
        self::assertSame(['url' => '/media/' . $photo['path']], $this->getJson('/api/v1/public/settings')['brand']['storefrontPhoto']);

        $this->send('DELETE', '/api/v1/admin/settings/appearance/storefront_photo', null, 200);
        self::assertFileDoesNotExist("{$dir}/{$base}-600.jpg");
        self::assertFileDoesNotExist("{$dir}/{$photo['path']}");
    }

    public function testOnlyTheOwnerUploads(): void
    {
        $this->loginAs('vedouci');
        self::assertSame(403, $this->upload('logo', $this->file(self::SVG), 'logo.svg')->getStatusCode());
        self::assertSame(0, (int) Database::run($this->pdo, "SELECT COUNT(*) FROM settings WHERE `key` = 'logo' AND value <> ''")->fetchColumn());
    }

    private function upload(string $key, ?string $file, string $name): ResponseInterface
    {
        if (!isset($this->cookies['bakery_csrf'])) {
            $this->request('GET', '/api/v1/csrf');
        }
        $files = $file === null ? [] : ['file' => new UploadedFile((new StreamFactory())->createStreamFromFile($file), $name, 'application/octet-stream', (int) filesize($file), UPLOAD_ERR_OK)];
        $request = (new ServerRequestFactory())->createServerRequest('POST', "http://localhost/api/v1/admin/settings/appearance/{$key}", ['REMOTE_ADDR' => '10.0.0.1'])
            ->withCookieParams($this->cookies)
            ->withHeader('X-CSRF-Token', $this->cookies['bakery_csrf'] ?? '')
            ->withUploadedFiles($files);

        return $this->app->handle($request);
    }

    private function file(string $content): string
    {
        $file = (string) tempnam(sys_get_temp_dir(), 'brand');
        file_put_contents($file, $content);

        return $file;
    }

    /**
     * @param int<1, max> $w
     * @param int<1, max> $h
     */
    private function png(int $w, int $h): string
    {
        $img = imagecreatetruecolor($w, $h);
        imagefilledrectangle($img, 0, 0, $w, $h, (int) imagecolorallocate($img, 140, 74, 34));
        $file = (string) tempnam(sys_get_temp_dir(), 'png');
        imagepng($img, $file);

        return $file;
    }

    /**
     * @param int<1, max> $w
     * @param int<1, max> $h
     */
    private function jpeg(int $w, int $h): string
    {
        $img = imagecreatetruecolor($w, $h);
        imagefilledrectangle($img, 0, 0, $w, $h, (int) imagecolorallocate($img, 200, 140, 90));
        $file = (string) tempnam(sys_get_temp_dir(), 'jpg');
        imagejpeg($img, $file, 90);

        return $file;
    }
}
