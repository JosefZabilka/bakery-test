<?php

declare(strict_types=1);

use Bakery\Delivery\DeliveryRules;
use Bakery\Support\Config;
use Bakery\Support\Database;
use Phinx\Seed\AbstractSeed;

/**
 * Phase 6 demo (dev only): delivery switched on with the Figma values, 1-hour slots Út–Pá
 * 9–17 and So 8–11 (2 deliveries each), and «Kam vozíme» (PSČ + Obec) around Lipová 12 (Praha 2).
 * Runs only while there are no slots, so saved admin changes survive a re-seed.
 */
final class A9DemoDeliverySeeder extends AbstractSeed
{
    /** @return list<string> */
    public function getDependencies(): array
    {
        return ['A8DemoProductionSeeder'];
    }

    public function run(): void
    {
        $config = Config::load(dirname(__DIR__, 2));
        if ($config->get('APP_ENV', 'prod') !== 'dev') {
            return;
        }
        $pdo = Database::connect($config);
        if ((int) Database::run($pdo, 'SELECT COUNT(*) FROM delivery_slots')->fetchColumn() > 0) {
            return;
        }
        Database::transaction($pdo, static function () use ($pdo): void {
            $now = gmdate('Y-m-d H:i:s');
            foreach (DeliveryRules::DEFAULTS + ['delivery_enabled' => '1'] as $key => $value) {
                Database::run($pdo, 'INSERT IGNORE INTO settings (`key`, `value`, updated_at) VALUES (?, ?, ?)', [$key, $value, $now]);
            }
            Database::run($pdo, "UPDATE settings SET `value` = '1' WHERE `key` = 'delivery_enabled'");
            $slots = [];
            foreach ([2, 3, 4, 5] as $weekday) {
                for ($h = 9; $h < 17; $h++) {
                    $slots[] = [$weekday, sprintf('%02d:00', $h), sprintf('%02d:00', $h + 1)];
                }
            }
            for ($h = 8; $h < 11; $h++) {
                $slots[] = [6, sprintf('%02d:00', $h), sprintf('%02d:00', $h + 1)];
            }
            foreach ($slots as [$weekday, $start, $end]) {
                Database::run($pdo, 'INSERT INTO delivery_slots (weekday, start_time, end_time, capacity) VALUES (?, ?, ?, 2)', [$weekday, $start, $end]);
            }
            // «Kam vozíme» (T-1176): PSČ + Obec, the website offers them sorted by town.
            $areas = [
                ['12000', 'Praha 2 – Vinohrady'],
                ['12800', 'Praha 2 – Nové Město'],
                ['11000', 'Praha 1'],
                ['13000', 'Praha 3 – Žižkov'],
                ['10100', 'Praha 10 – Vršovice'],
                ['14000', 'Praha 4 – Nusle'],
            ];
            foreach ($areas as [$postcode, $city]) {
                Database::run($pdo, 'INSERT INTO delivery_zones (postcode, city, created_at) VALUES (?, ?, ?)', [$postcode, $city, $now]);
            }
        });
    }
}
