<?php

declare(strict_types=1);

namespace Bakery\Tests\Unit;

use Bakery\Catalog\Media;
use PHPUnit\Framework\TestCase;

final class MediaTest extends TestCase
{
    public function testUploadedPhotoIsFourThirdsWithThumbAndAlt(): void
    {
        $media = new Media('/tmp', '/media');
        $photo = $media->photo('products/7-abcd', '{"widths":[600,1200],"formats":["avif","webp","jpg"]}', '  Chléb na prkénku ');
        self::assertNotNull($photo);
        self::assertSame('/media/products/7-abcd-1200.jpg', $photo['src']);
        self::assertSame('/media/products/7-abcd-600.webp', $photo['thumb'], 'thumb = WebP when the variants have it');
        self::assertSame([1200, 900], [$photo['width'], $photo['height']]);
        self::assertSame('/media/products/7-abcd-600.webp 600w, /media/products/7-abcd-1200.webp 1200w', $photo['sources']['webp']);
        self::assertSame('Chléb na prkénku', $photo['alt']);
    }

    public function testSeededDemoPhotoKeepsItsRatioAndWidths(): void
    {
        $photo = (new Media('/tmp', 'https://system.test/media'))->photo('mock/v2/bageta', '{"widths":[400,160,636],"formats":["webp","jpg"],"ratio":[4,5]}');
        self::assertNotNull($photo);
        self::assertSame('https://system.test/media/mock/v2/bageta-636.jpg', $photo['src']);
        self::assertSame('https://system.test/media/mock/v2/bageta-160.webp', $photo['thumb']);
        $jpegOnly = (new Media('/tmp', '/media'))->photo('mock/v2/k', '{"widths":[160,668],"formats":["jpg"]}');
        self::assertSame('/media/mock/v2/k-160.jpg', $jpegOnly['thumb'] ?? null, 'no WebP variant = JPEG thumb');
        self::assertSame([636, 795], [$photo['width'], $photo['height']]);
        self::assertSame(['webp', 'jpg'], array_keys($photo['sources']));
        self::assertSame('', $photo['alt']);
    }

    public function testOldSingleJpegAndBrokenVariantsStayUsable(): void
    {
        $media = new Media('/tmp', '/media');
        self::assertNull($media->photo(null, null));
        $old = $media->photo('mock/rolls.jpg', null, null);
        self::assertSame(['src' => '/media/mock/rolls.jpg', 'thumb' => '/media/mock/rolls.jpg', 'width' => null, 'height' => null, 'sources' => [], 'alt' => ''], $old);
        self::assertSame('/media/mock/x.jpg', $media->photo('mock/x.jpg', '{"widths":[],"formats":["jpg"]}')['src'] ?? null);
        self::assertSame(900, $media->photo('p/1', '{"widths":[1200],"formats":["jpg"],"ratio":[0,5]}')['height'] ?? null, 'bad ratio = 4:3');
    }

    public function testGalleryReadsPathsVariantsAndAltsAndSkipsJunk(): void
    {
        $media = new Media('/tmp', '/media');
        $json = json_encode([
            ['path' => 'mock/v2/k-2', 'variants' => ['widths' => [160, 668], 'formats' => ['jpg'], 'ratio' => [4, 5]], 'alt' => 'Krajíce'],
            ['nope' => true],
            'junk',
            ['path' => 'mock/old.jpg'],
        ], JSON_THROW_ON_ERROR);
        $gallery = $media->gallery($json);
        self::assertCount(2, $gallery);
        self::assertSame(['/media/mock/v2/k-2-668.jpg', 835, 'Krajíce'], [$gallery[0]['src'], $gallery[0]['height'], $gallery[0]['alt']]);
        self::assertSame('/media/mock/old.jpg', $gallery[1]['src']);
        self::assertSame([], $media->gallery(null));
        self::assertSame([], $media->gallery('{'));
    }
}
