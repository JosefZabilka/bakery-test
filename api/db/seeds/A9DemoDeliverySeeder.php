<?php

declare(strict_types=1);

use Bakery\Delivery\DeliveryRules;
use Bakery\Support\Config;
use Bakery\Support\Database;
use Phinx\Seed\AbstractSeed;

/**
 * Phase 6 demo (dev only): delivery switched on with the Figma values, 1-hour slots Út–Pá
 * 9–17 and So 8–11 (2 deliveries each), and the area list around Lipová 12 (Praha 2).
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
            $zones = [
                ['12000', null, 'Praha 2 – Vinohrady', 1.5],
                ['12800', null, 'Praha 2 – Nové Město', 2.5],
                ['11000', null, 'Praha 1', 3.0],
                ['13000', null, 'Praha 3 – Žižkov', 3.5],
                ['10100', 'Francouzská', 'Praha 10 – Vršovice', 4.0],
                ['14000', null, 'Praha 4 – Nusle', 5.5],
                ['15000', null, 'Praha 5', 8.0],
            ];
            foreach ($zones as [$postcode, $street, $city, $km]) {
                Database::run($pdo, 'INSERT INTO delivery_zones (postcode, street, city, distance_km, created_at) VALUES (?, ?, ?, ?, ?)', [$postcode, $street, $city, $km, $now]);
            }
        });
    }
}
