<?php

declare(strict_types=1);

use Bakery\Support\Config;
use Bakery\Support\Database;
use Phinx\Seed\AbstractSeed;

/**
 * Mock catalogue and pickup times (Q3, Q5): 14 products in 4 categories,
 * open Út–Pá 7–18 and So 7–12. Photos are Pixabay stand-ins (outputs/t922/photos).
 * Only fills empty tables, so admin changes survive a re-seed.
 */
final class A4CatalogSeeder extends AbstractSeed
{
    public function run(): void
    {
        $pdo = $this->getAdapter()->getConnection();
        $this->copyMockPhotos();

        if ((int) Database::run($pdo, 'SELECT COUNT(*) FROM product_categories')->fetchColumn() === 0) {
            $stmt = $pdo->prepare('INSERT INTO product_categories (slug, name, sort) VALUES (?, ?, ?)');
            foreach ([['chleb', 'Chléb'], ['pecivo', 'Pečivo'], ['sladke', 'Sladké'], ['vanocka', 'Vánočka']] as $i => [$slug, $name]) {
                $stmt->execute([$slug, $name, $i]);
            }
        }

        if ((int) Database::run($pdo, 'SELECT COUNT(*) FROM products')->fetchColumn() === 0) {
            $categories = Database::run($pdo, 'SELECT slug, id FROM product_categories')->fetchAll(PDO::FETCH_KEY_PAIR);
            $all = [2, 3, 4, 5, 6];
            // [category, name, slug, description, weight g, price Kč, daily limit|null, baking days, photo]
            $products = [
                ['chleb', 'Kváskový chléb', 'kvaskovy-chleb', 'Žitno-pšeničný chléb na kvásku, 18 hodin zrání.', 1000, 89, 40, $all, 'bread-bag.jpg'],
                ['chleb', 'Žitný chléb s kmínem', 'zitny-chleb-s-kminem', 'Tmavý žitný chléb s celým kmínem.', 900, 79, 30, $all, 'rye.jpg'],
                ['chleb', 'Chléb se semínky', 'chleb-se-seminky', 'Lněné, slunečnicové a dýňové semínko.', 800, 95, 20, [2, 4, 6], 'seeded.jpg'],
                ['chleb', 'Špaldový chléb', 'spaldovy-chleb', 'Celozrnná špalda z Herbia Mohelnice.', 750, 109, 15, [3, 5], 'spelt.jpg'],
                ['pecivo', 'Rohlík tukový', 'rohlik-tukovy', null, 43, 5, null, $all, 'rolls.jpg'],
                ['pecivo', 'Kaiserka', 'kaiserka', 'Pšeničná houska s mákem.', 60, 9, 120, $all, 'rolls.jpg'],
                ['pecivo', 'Bageta', 'bageta', 'Křupavá bageta s dlouhým vedením těsta.', 250, 39, 40, $all, 'baguette.jpg'],
                ['pecivo', 'Celozrnná bulka', 'celozrnna-bulka', null, 80, 14, 60, [2, 3, 4, 5], 'rolls.jpg'],
                ['sladke', 'Máslový croissant', 'maslovy-croissant', 'Listové těsto z francouzského másla.', 70, 35, 50, $all, 'croissant.jpg'],
                ['sladke', 'Skořicový šnek', 'skoricovy-snek', null, 110, 39, 30, [5, 6], 'cinnamon-roll.jpg'],
                ['sladke', 'Tvarohový koláč', 'tvarohovy-kolac', 'Kynutý koláč s tvarohem a rozinkami.', 90, 29, 40, $all, 'kolac-crop.jpg'],
                ['sladke', 'Makový koláč', 'makovy-kolac', null, 90, 29, 30, [3, 5, 6], null],
                ['vanocka', 'Vánočka s rozinkami', 'vanocka-s-rozinkami', 'Pletená vánočka s rozinkami a mandlemi.', 500, 129, 15, [5, 6], 'vanocka.jpg'],
                ['vanocka', 'Vánočka bez rozinek', 'vanocka-bez-rozinek', null, 500, 119, 10, [5, 6], 'vanocka.jpg'],
            ];
            $insert = $pdo->prepare('INSERT INTO products (category_id, name, slug, description, weight_g, price_czk,
                default_daily_limit, visible_on_web, photo_path, sort, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, UTC_TIMESTAMP())');
            $day = $pdo->prepare('INSERT INTO product_baking_days (product_id, weekday) VALUES (?, ?)');
            foreach ($products as $i => [$cat, $name, $slug, $desc, $weight, $price, $limit, $days, $photo]) {
                $insert->execute([$categories[$cat], $name, $slug, $desc, $weight, $price, $limit, $photo === null ? null : 'mock/' . $photo, $i]);
                $id = (int) $pdo->lastInsertId();
                foreach ($days as $weekday) {
                    $day->execute([$id, $weekday]);
                }
            }
        }

        if ((int) Database::run($pdo, 'SELECT COUNT(*) FROM opening_hours')->fetchColumn() === 0) {
            $stmt = $pdo->prepare('INSERT INTO opening_hours (weekday, open_time, close_time) VALUES (?, ?, ?)');
            foreach ([2, 3, 4, 5] as $weekday) {
                $stmt->execute([$weekday, '07:00', '18:00']);
            }
            $stmt->execute([6, '07:00', '12:00']);
        }

        if ((int) Database::run($pdo, 'SELECT COUNT(*) FROM pickup_windows')->fetchColumn() === 0) {
            $stmt = $pdo->prepare('INSERT INTO pickup_windows (weekday, start_time, end_time, capacity) VALUES (?, ?, ?, ?)');
            foreach ([2, 3, 4, 5] as $weekday) {
                foreach ([['07:00', '09:00', 15], ['09:00', '11:00', 12], ['11:00', '13:00', 10], ['13:00', '15:00', 10], ['15:00', '18:00', 15]] as [$start, $end, $cap]) {
                    $stmt->execute([$weekday, $start, $end, $cap]);
                }
            }
            foreach ([['07:00', '09:00', 15], ['09:00', '11:00', 15], ['11:00', '12:00', 8]] as [$start, $end, $cap]) {
                $stmt->execute([6, $start, $end, $cap]);
            }
        }
    }

    /** Pixabay stand-ins (db/seeds/mock-photos, 800 px, sources in SOURCES.md) → MEDIA_DIR/mock. */
    private function copyMockPhotos(): void
    {
        $config = Config::load(dirname(__DIR__, 2));
        $target = $config->path('MEDIA_DIR', dirname(__DIR__, 2), dirname(__DIR__, 2) . '/public/media') . '/mock';
        if (!is_dir($target) && !mkdir($target, 0775, true) && !is_dir($target)) {
            throw new RuntimeException("Cannot create {$target}");
        }
        foreach (glob(__DIR__ . '/mock-photos/*.jpg') ?: [] as $file) {
            if (!is_file($target . '/' . basename($file))) {
                copy($file, $target . '/' . basename($file));
            }
        }
    }
}
