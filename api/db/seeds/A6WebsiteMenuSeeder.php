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
    // Copy from Figma W-M46–W-M49 (T1023 specs). Facts are «Label – value» rows (the web splits them).
    private const CATEGORIES = [
        'chleb' => [
            'title' => 'Chléb z vlastního kvasu',
            'lead' => 'Chleba pečeme z vlastního žitného kvasu, který krmíme dvakrát denně. Těsto zraje přes noc v chladu a ráno ho pečeme na kameni.',
            'facts' => ['Kvas zraje – 18 hodin', 'První chleby z pece – v 5:00', 'Čerstvý vydrží – 3 dny v plátěném sáčku'],
            'tips' => [
                'V plátěném sáčku nebo v chlebníku, ne v igelitu.',
                'Nakrojenou stranou dolů na prkénku, kůrka zůstane křupavá.',
                'Na víc dní ho nakrájejte a zamrazte, rozmrazíte v toustovači.',
            ],
            'photo' => 'bread-bag.jpg',
        ],
        'pecivo' => [
            'title' => 'Pečivo každé ráno čerstvé',
            'lead' => 'Rohlíky, bagety a housky pečeme třikrát denně v malých várkách, aby byly křupavé i odpoledne.',
            'facts' => ['Pečeme – v 5:00, 10:00 a 14:00', 'Bagety – dvakrát denně', 'Mouka – z mlýna Herbia v Mohelnici'],
            'tips' => [
                'Od 50 kusů upečeme várku jen pro vás na zvolený čas.',
                'Rohlíky a housky vám rádi nakrájíme.',
                'Velkou objednávku vám připravíme k vyzvednutí na zvolený čas.',
            ],
            'photo' => 'rolls.jpg',
        ],
        'sladke' => [
            'title' => 'Sladké z pravého másla',
            'lead' => 'Šneky, croissanty a koláče děláme z pravého másla, tvarohu z Olešnice a vlastních náplní. V sobotu pečeme dvojnásobek.',
            'facts' => ['Máslo – 82 %, žádný margarín', 'Těsto na croissanty – skládáme 2 dny', 'Nejvíc sladkého – v sobotu ráno'],
            'tips' => [
                'Nejkřupavější jsou do poledne, rezervujte je na ranní čas.',
                'Druhý den je ohřejte 3 minuty v troubě na 180 °C.',
                'Koláče s tvarohem uložte do lednice.',
            ],
            'photo' => 'croissant.jpg',
        ],
        'vanocka' => [
            'title' => 'Vánočka podle receptu z roku 1998',
            'lead' => 'Vánočku pleteme z devíti pramenů podle receptu z roku 1998, s rozinkami, mandlemi a citronovou kůrou. Pečeme ji v pátek a v sobotu.',
            'facts' => ['Pečeme – v pátek a v sobotu', 'Rezervace – do čtvrtka 18:00', 'Čerstvá vydrží – 4 dny v sáčku'],
            'tips' => [
                'Od 1. 12. pečeme vánočky každý den kromě pondělí.',
                'Na 23. a 24. 12. je rezervujte nejpozději do 20. 12.',
                'Deset a více kusů připravíme jako velkou objednávku.',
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
