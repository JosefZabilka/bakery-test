<?php

declare(strict_types=1);

use Bakery\Support\Config;
use Phinx\Seed\AbstractSeed;

/**
 * Demo photos (T-1120): one photo per product (4:5) and per category (4:3 hero + 4:5 tile), cropped
 * by Bragi from the Pixabay stand-ins (db/seeds/mock-photos/v2, sources in ../SOURCES.md), each in
 * 160 px / 400 (640) px / full width as AVIF, WebP and JPEG, with Czech alt texts (Eitri, T-1119).
 *
 * Replaces only seeded stand-ins (photo_path mock/…): photos the bakery uploaded in the admin are
 * never touched, and an alt text edited in the admin stays. Products without a fitting photo yet
 * show the text tile (their old stand-in showed a different product). Safe to run again; runs on
 * upgrades too, so older installs lose the duplicate stand-ins.
 */
final class B1DemoPhotosSeeder extends AbstractSeed
{
    private const FORMATS = ['avif', 'webp', 'jpg'];

    /** slug → [file, full width, alt] (4:5, widths 160 / 400 / full). */
    private const PRODUCTS = [
        'kvaskovy-chleb' => ['kvaskovy-chleb', 668, 'Kváskový chléb: kulatý bochník s naříznutou kůrkou, vedle nakrájené krajíce'],
        'zitny-chleb-s-kminem' => ['zitny-chleb-s-kminem', 680, 'Žitný chléb s kmínem: pekař drží tmavý bochník s popraskanou kůrkou'],
        'chleb-se-seminky' => ['chleb-se-seminky', 680, 'Chléb se semínky: nakrojený bochník se semínky na kůrce'],
        'spaldovy-chleb' => ['spaldovy-chleb', 680, 'Špaldový chléb: bochník vykynutý v proutěném košíčku'],
        'psenicny-chleb' => ['psenicny-chleb', 684, 'Pšeničný chléb: bochník s popraskanou kůrkou posypanou moukou'],
        'toustovy-chleb' => ['toustovy-chleb', 704, 'Toustový chléb: hranaté bochníky z formy na pečicím papíře'],
        'kaiserka' => ['kaiserka', 680, 'Kaiserka: zlatavé pečivo s křupavou kůrkou'],
        'bageta' => ['bageta', 636, 'Bageta: bagety se zlatavou křupavou kůrkou'],
        'celozrnna-bulka' => ['celozrnna-bulka', 680, 'Celozrnná bulka: kulaté bulky posypané semínky'],
        'maslovy-croissant' => ['maslovy-croissant', 960, 'Máslový croissant: hromada lesklých zlatavých croissantů'],
        'skoricovy-snek' => ['skoricovy-snek', 680, 'Skořicový šnek: dva stočené šneky na bílém talíři'],
        'vanocka-s-rozinkami' => ['vanocka-s-rozinkami', 680, 'Vánočka s rozinkami: upletené světlé pečivo s lesklou kůrkou'],
    ];

    /** Detail gallery (photos 2 and 3) of the showcase product. */
    private const GALLERY = [
        'kvaskovy-chleb' => [
            ['kvaskovy-chleb-2', 668, 'Kváskový chléb: nakrájené krajíce se světlou střídou v papírovém sáčku'],
            ['kvaskovy-chleb-3', 684, 'Kváskový chléb: bochníky s popraskanou kůrkou posypanou moukou'],
        ],
    ];

    /** No own photo yet (Bragi, T-1118): the old stand-in showed another product, so the text tile. */
    private const WITHOUT_PHOTO = ['rohlik-tukovy', 'tvarohovy-kolac', 'vanocka-bez-rozinek', 'mini-vanocka'];

    /** slug → [hero 4:3 full width, hero alt, tile 4:5 full width]; files kategorie-<slug>-4x3 / -4x5. */
    private const CATEGORIES = [
        'chleb' => [1137, 'Pekař drží bochník s popraskanou kůrkou'],
        'pecivo' => [1064, 'Bagety s křupavou kůrkou naskládané na sobě'],
        'sladke' => [960, 'Hromada zlatavých máslových croissantů'],
        'vanocka' => [1133, 'Upletené světlé pečivo s lesklou kůrkou'],
    ];

    /** @return list<string> */
    public function getDependencies(): array
    {
        return ['A6WebsiteMenuSeeder'];
    }

    public function run(): void
    {
        $this->copyFiles();
        $pdo = $this->getAdapter()->getConnection();
        $variants = static fn(int $mid, int $full, array $ratio): string => json_encode(
            ['widths' => [160, $mid, $full], 'formats' => self::FORMATS, 'ratio' => $ratio],
            JSON_THROW_ON_ERROR,
        );

        $product = $pdo->prepare("UPDATE products SET photo_path = ?, photo_variants = ?, photo_alt = COALESCE(photo_alt, ?) WHERE slug = ? AND photo_path LIKE 'mock/%'");
        foreach (self::PRODUCTS as $slug => [$file, $full, $alt]) {
            $product->execute(['mock/v2/' . $file, $variants(400, $full, [4, 5]), $alt, $slug]);
        }
        $gallery = $pdo->prepare("UPDATE products SET gallery = ? WHERE slug = ? AND gallery IS NULL AND photo_path LIKE 'mock/v2/%'");
        foreach (self::GALLERY as $slug => $photos) {
            $items = array_map(static fn(array $p): array => [
                'path' => 'mock/v2/' . $p[0],
                'variants' => ['widths' => [160, 400, $p[1]], 'formats' => self::FORMATS, 'ratio' => [4, 5]],
                'alt' => $p[2],
            ], $photos);
            $gallery->execute([json_encode($items, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE), $slug]);
        }
        $clear = $pdo->prepare("UPDATE products SET photo_path = NULL, photo_variants = NULL WHERE slug = ? AND photo_path LIKE 'mock/%' AND photo_path NOT LIKE 'mock/v2/%'");
        foreach (self::WITHOUT_PHOTO as $slug) {
            $clear->execute([$slug]);
        }

        $category = $pdo->prepare("UPDATE product_categories SET photo_path = ?, photo_variants = ?, photo_alt = COALESCE(photo_alt, ?) WHERE slug = ? AND (photo_path IS NULL OR photo_path LIKE 'mock/%')");
        $tile = $pdo->prepare("UPDATE product_categories SET tile_photo_path = ?, tile_photo_variants = ? WHERE slug = ? AND (tile_photo_path IS NULL OR tile_photo_path LIKE 'mock/%')");
        foreach (self::CATEGORIES as $slug => [$full, $alt]) {
            $category->execute(["mock/v2/kategorie-{$slug}-4x3", $variants(640, $full, [4, 3]), $alt, $slug]);
            $tile->execute(["mock/v2/kategorie-{$slug}-4x5", $variants(400, 680, [4, 5]), $slug]);
        }
    }

    /** db/seeds/mock-photos/v2 → MEDIA_DIR/mock/v2 (existing files stay). */
    private function copyFiles(): void
    {
        $config = Config::load(dirname(__DIR__, 2));
        $target = $config->path('MEDIA_DIR', dirname(__DIR__, 2), dirname(__DIR__, 2) . '/public/media') . '/mock/v2';
        if (!is_dir($target) && !mkdir($target, 0775, true) && !is_dir($target)) {
            throw new RuntimeException("Cannot create {$target}");
        }
        foreach (glob(__DIR__ . '/mock-photos/v2/*') ?: [] as $file) {
            if (preg_match('/\.(avif|webp|jpg)$/', $file) === 1 && !is_file($target . '/' . basename($file))) {
                copy($file, $target . '/' . basename($file));
            }
        }
    }
}
