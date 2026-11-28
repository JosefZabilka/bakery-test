<?php

declare(strict_types=1);

use Bakery\Support\Database;
use Phinx\Seed\AbstractSeed;

/**
 * Phase 2 full menu (mock, Q5/Q8/Q9): category page texts, the products the Figma category pages
 * show (Chléb 6, Pečivo 4, Sladké 4, Vánočka 3), descriptions, EU allergens and Domů favourites.
 * Tops up existing data only: fills empty fields, adds missing slugs, never overwrites admin edits.
 */
final class A6WebsiteMenuSeeder extends AbstractSeed
{
    private const CATEGORIES = [
        'chleb' => [
            'title' => 'Chléb z vlastního kvasu',
            'lead' => 'Žitný kvas krmíme každý den. Těsto zraje přes noc, proto má chléb vláčnou střídu a křupavou kůrku.',
            'facts' => ['Kvas krmíme každý den', 'Těsto zraje 18 hodin', 'Bez konzervantů a zlepšujících přípravků'],
            'tips' => [
                'Chléb skladujte v plátěném sáčku nebo v chlebníku, ne v igelitu.',
                'Den starý chléb oživíte pár minutami v troubě na 180 °C.',
                'Krajíce můžete zamrazit a opékat rovnou z mrazáku.',
            ],
            'photo' => 'bread-bag.jpg',
        ],
        'pecivo' => [
            'title' => 'Pečivo každé ráno čerstvé',
            'lead' => 'Rohlíky, kaiserky a bagety pečeme od čtyř ráno, aby byly na pultu teplé, když otevíráme.',
            'facts' => ['První plech v 6:30', 'Mouka z českých mlýnů', 'Bagety s dlouhým vedením těsta'],
            'tips' => [
                'Pečivo na snídani si rezervujte do 18:00 den předem.',
                'Bagetu pokropte vodou a dejte na 3 minuty do trouby.',
                'Na víkend pečeme víc celozrnného.',
            ],
            'photo' => 'rolls.jpg',
        ],
        'sladke' => [
            'title' => 'Sladké z pravého másla',
            'lead' => 'Koláče, šneci a croissanty z pravého másla, tvarohu z farmy a máku, který si meleme sami.',
            'facts' => ['Pravé máslo, žádné ztužené tuky', 'Tvaroh z farmy', 'Mák meleme čerstvý'],
            'tips' => [
                'Croissant je nejlepší do pár hodin po upečení.',
                'Koláče vydrží do druhého dne pod utěrkou.',
                'Na oslavu objednejte aspoň dva dny předem.',
            ],
            'photo' => 'croissant.jpg',
        ],
        'vanocka' => [
            'title' => 'Vánočka podle babičky',
            'lead' => 'Pleteme ji ručně, s máslem, citronovou kůrou a mandlemi. Pečeme ji v pátek a v sobotu.',
            'facts' => ['Pletená ručně z devíti pramenů', 'Máslo, žloutky a citronová kůra', 'Jen v pátek a v sobotu'],
            'tips' => [
                'Vánočku skladujte zabalenou v utěrce.',
                'Starší vánočka je skvělá na francouzský toast.',
                'Na Vánoce si ji rezervujte s předstihem.',
            ],
            'photo' => 'vanocka.jpg',
        ],
    ];

    // [category, name, slug, description, weight g, price Kč, daily limit|null, baking days, photo]
    private const NEW_PRODUCTS = [
        ['chleb', 'Pšeničný chléb', 'psenicny-chleb', 'Světlý chléb s jemnou střídou, na toasty i ke snídani.', 700, 69, 25, [2, 3, 4, 5, 6], 'bread-bag.jpg'],
        ['chleb', 'Toustový chléb', 'toustovy-chleb', 'Měkký chléb pečený ve formě, nakrájený na plátky.', 500, 59, 20, [2, 4, 6], 'spelt.jpg'],
        ['vanocka', 'Mini vánočka', 'mini-vanocka', 'Malá pletená vánočka pro dva, s rozinkami.', 250, 69, 20, [5, 6], 'vanocka.jpg'],
    ];

    private const DESCRIPTIONS = [
        'rohlik-tukovy' => 'Klasický tukový rohlík, pečený každé ráno.',
        'celozrnna-bulka' => 'Bulka z celozrnné pšeničné mouky se slunečnicí.',
        'skoricovy-snek' => 'Kynutý šnek se skořicí a máslovou polevou.',
        'makovy-kolac' => 'Kynutý koláč s mákem, který si meleme sami.',
        'vanocka-bez-rozinek' => 'Pletená vánočka s máslem a citronovou kůrou, bez rozinek.',
    ];

    /** EU allergen numbers (1 lepek, 3 vejce, 7 mléko, 8 skořápkové plody, 11 sezam). */
    private const ALLERGENS = [
        'kvaskovy-chleb' => [1], 'zitny-chleb-s-kminem' => [1], 'chleb-se-seminky' => [1, 11], 'spaldovy-chleb' => [1],
        'psenicny-chleb' => [1], 'toustovy-chleb' => [1, 7],
        'rohlik-tukovy' => [1, 7], 'kaiserka' => [1], 'bageta' => [1], 'celozrnna-bulka' => [1],
        'maslovy-croissant' => [1, 3, 7], 'skoricovy-snek' => [1, 3, 7], 'tvarohovy-kolac' => [1, 3, 7], 'makovy-kolac' => [1, 3, 7],
        'vanocka-s-rozinkami' => [1, 3, 7, 8], 'vanocka-bez-rozinek' => [1, 3, 7], 'mini-vanocka' => [1, 3, 7],
    ];

    private const FEATURED = ['kvaskovy-chleb', 'rohlik-tukovy', 'maslovy-croissant', 'tvarohovy-kolac'];

    private const IN_STORE_ALSO = ['Káva s sebou', 'Chlebíčky a bagety', 'Mléko a máslo z farmy', 'Domácí marmelády'];

    /** @return list<string> */
    public function getDependencies(): array
    {
        return ['A4CatalogSeeder'];
    }

    public function run(): void
    {
        $pdo = $this->getAdapter()->getConnection();
        $json = static fn(array $v): string => json_encode($v, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);

        $category = $pdo->prepare('UPDATE product_categories SET title = COALESCE(title, ?), `lead` = COALESCE(`lead`, ?),
            facts_json = COALESCE(facts_json, ?), tips_json = COALESCE(tips_json, ?), photo_path = COALESCE(photo_path, ?) WHERE slug = ?');
        foreach (self::CATEGORIES as $slug => $c) {
            $category->execute([$c['title'], $c['lead'], $json($c['facts']), $json($c['tips']), 'mock/' . $c['photo'], $slug]);
        }

        $categories = Database::run($pdo, 'SELECT slug, id FROM product_categories')->fetchAll(PDO::FETCH_KEY_PAIR);
        $insert = $pdo->prepare('INSERT INTO products (category_id, name, slug, description, weight_g, price_czk,
            default_daily_limit, visible_on_web, photo_path, sort, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, UTC_TIMESTAMP())');
        $day = $pdo->prepare('INSERT INTO product_baking_days (product_id, weekday) VALUES (?, ?)');
        foreach (self::NEW_PRODUCTS as [$cat, $name, $slug, $desc, $weight, $price, $limit, $days, $photo]) {
            if (!isset($categories[$cat]) || Database::run($pdo, 'SELECT id FROM products WHERE slug = ?', [$slug])->fetchColumn() !== false) {
                continue;
            }
            $sort = (int) Database::run($pdo, 'SELECT COALESCE(MAX(sort), 0) + 1 FROM products WHERE category_id = ?', [$categories[$cat]])->fetchColumn();
            $insert->execute([$categories[$cat], $name, $slug, $desc, $weight, $price, $limit, 'mock/' . $photo, $sort]);
            $id = (int) $pdo->lastInsertId();
            foreach ($days as $weekday) {
                $day->execute([$id, $weekday]);
            }
        }

        $description = $pdo->prepare('UPDATE products SET description = ? WHERE slug = ? AND description IS NULL');
        foreach (self::DESCRIPTIONS as $slug => $text) {
            $description->execute([$text, $slug]);
        }
        $allergens = $pdo->prepare('UPDATE products SET allergens = ? WHERE slug = ? AND allergens IS NULL');
        foreach (self::ALLERGENS as $slug => $codes) {
            $allergens->execute([$json($codes), $slug]);
        }
        if ((int) Database::run($pdo, 'SELECT COUNT(*) FROM products WHERE featured = 1')->fetchColumn() === 0) {
            Database::run($pdo, 'UPDATE products SET featured = 1 WHERE slug IN (' . Database::placeholders(self::FEATURED) . ')', self::FEATURED);
        }
        Database::run($pdo, "INSERT IGNORE INTO settings (`key`, `value`) VALUES ('home_in_store_also', ?)", [$json(self::IN_STORE_ALSO)]);
    }
}
