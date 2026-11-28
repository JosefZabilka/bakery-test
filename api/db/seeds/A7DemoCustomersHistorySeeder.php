<?php

declare(strict_types=1);

use Bakery\Support\Config;
use Bakery\Support\Database;
use Phinx\Seed\AbstractSeed;

/**
 * Phase 4 demo data (dev only): ~10 weeks of past orders for Statistiky (mostly picked up,
 * some cancelled by the customer / the shop, a few large ones) and customer accounts for
 * Zákazníci (one blocked, one with a staff note and an address). Past orders are written
 * straight into the tables (no e-mails). Runs only while there are no orders older than 14 days.
 */
final class A7DemoCustomersHistorySeeder extends AbstractSeed
{
    private const DAYS = 70;
    private const PEOPLE = [
        ['Jana Dvořáková', 'jana.dvorakova@example.cz', '+420601234567'],
        ['Lukáš Novák', 'lukas.novak@example.cz', '+420777888999'],
        ['Petra Svobodová', 'petra.svobodova@example.cz', '+420603111222'],
        ['Tomáš Černý', 'tomas.cerny@example.cz', null],
        ['Marie Procházková', 'marie.prochazkova@example.cz', '+420608555444'],
        ['Karel Veselý', 'karel.vesely@example.cz', '+420731000111'],
        ['Eva Horáková', 'eva.horakova@example.cz', null],
        ['Jiří Marek', 'jiri.marek@example.cz', '+420724333222'],
    ];

    /** @return list<string> */
    public function getDependencies(): array
    {
        return ['A5DemoReservationsSeeder', 'A6WebsiteMenuSeeder'];
    }

    public function run(): void
    {
        $config = Config::load(dirname(__DIR__, 2));
        if ($config->get('APP_ENV', 'prod') !== 'dev') {
            return;
        }
        $pdo = Database::connect($config);
        $today = new DateTimeImmutable('today', new DateTimeZone('Europe/Prague'));
        if ((int) Database::run($pdo, 'SELECT COUNT(*) FROM reservations WHERE pickup_date < ?', [$today->modify('-14 days')->format('Y-m-d')])->fetchColumn() > 0) {
            return;
        }
        mt_srand(2026);
        $products = Database::all($pdo, 'SELECT id, name, price_czk FROM products WHERE deleted_at IS NULL ORDER BY id');
        if ($products === []) {
            return;
        }
        $hash = password_hash('Zakaznik-2026', PASSWORD_ARGON2ID);
        $customers = [];
        foreach (self::PEOPLE as $i => [$name, $email, $phone]) {
            $id = Database::run($pdo, 'SELECT id FROM customers WHERE email = ?', [$email])->fetchColumn();
            if ($id === false) {
                Database::run($pdo, 'INSERT INTO customers (name, email, phone, created_at) VALUES (?, ?, ?, ?)', [
                    $name, $email, $phone, $today->modify('-' . (self::DAYS + 10 - $i) . ' days')->format('Y-m-d 08:00:00'),
                ]);
                $id = (int) $pdo->lastInsertId();
            }
            $customers[] = ['id' => (int) $id, 'name' => $name, 'email' => $email, 'phone' => $phone];
            // The last one is a guest (no account), everyone else registered.
            if ($i < count(self::PEOPLE) - 1 && Database::run($pdo, 'SELECT 1 FROM customer_accounts WHERE email = ?', [$email])->fetchColumn() === false) {
                Database::run($pdo, 'INSERT INTO customer_accounts (customer_id, email, password_hash, email_verified_at, last_login_at, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
                    $id, $email, $hash, $today->modify('-60 days')->format('Y-m-d 09:00:00'),
                    $today->modify('-' . ($i + 1) . ' days')->format('Y-m-d 17:30:00'), $today->modify('-' . (self::DAYS - $i * 5) . ' days')->format('Y-m-d 08:30:00'),
                ]);
            }
        }
        $owner = Database::run($pdo, "SELECT s.id FROM staff_users s JOIN roles r ON r.id = s.role_id WHERE r.slug = 'majitel' ORDER BY s.id LIMIT 1")->fetchColumn();
        Database::run($pdo, 'UPDATE customer_accounts SET blocked_at = ?, blocked_by = ? WHERE email = ?', [$today->modify('-3 days')->format('Y-m-d 10:00:00'), $owner === false ? null : $owner, 'karel.vesely@example.cz']);
        Database::run($pdo, 'UPDATE customers SET staff_note = ? WHERE email = ?', ['Chodí v pátek ráno, chleba nakrájet.', 'jana.dvorakova@example.cz']);
        $janaAccount = Database::run($pdo, 'SELECT id FROM customer_accounts WHERE email = ?', ['jana.dvorakova@example.cz'])->fetchColumn();
        if ($janaAccount !== false && Database::run($pdo, 'SELECT 1 FROM customer_addresses WHERE account_id = ?', [$janaAccount])->fetchColumn() === false) {
            Database::run($pdo, 'INSERT INTO customer_addresses (account_id, street, city, postcode, is_default, created_at) VALUES (?, ?, ?, ?, 1, UTC_TIMESTAMP())', [$janaAccount, 'Lipová 3', 'Praha', '11000']);
        }

        $orders = 0;
        for ($back = self::DAYS; $back >= 1; $back--) {
            $day = $today->modify("-{$back} days");
            $windows = Database::all($pdo, 'SELECT id, start_time, end_time FROM pickup_windows WHERE weekday = ? AND deleted_at IS NULL ORDER BY start_time', [(int) $day->format('N')]);
            if ($windows === []) {
                continue;
            }
            $count = mt_rand(2, (int) $day->format('N') >= 5 ? 9 : 6);
            for ($n = 0; $n < $count; $n++) {
                $c = $customers[mt_rand(0, count($customers) - 1)];
                $w = $windows[mt_rand(0, count($windows) - 1)];
                $lines = [];
                $large = mt_rand(1, 25) === 1;
                foreach ((array) array_rand($products, min(count($products), mt_rand(1, 3))) as $k) {
                    $lines[] = [$products[$k], $large ? mt_rand(10, 25) : mt_rand(1, 4)];
                }
                $roll = mt_rand(1, 100);
                [$status, $source] = $roll <= 6 ? ['cancelled', 'customer'] : ($roll <= 9 ? ['cancelled', 'staff'] : ['picked_up', null]);
                $total = array_sum(array_map(static fn(array $l): int => (int) $l[0]['price_czk'] * $l[1], $lines));
                $pieces = array_sum(array_column($lines, 1));
                $created = $day->modify('-' . mt_rand(1, 3) . ' days')->setTime(mt_rand(7, 20), mt_rand(0, 59))->setTimezone(new DateTimeZone('UTC'));
                Database::run($pdo, 'INSERT INTO reservations (customer_id, customer_name, customer_email, customer_phone, channel, fulfilment, pickup_date, window_id, window_start, window_end,
                        status, total_czk, item_count, created_at, cancelled_at, cancel_source)
                    VALUES (?, ?, ?, ?, ?, \'pickup\', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
                    $c['id'], $c['name'], $c['email'], $c['phone'], mt_rand(1, 4) === 1 ? 'phone' : 'web', $day->format('Y-m-d'), $w['id'], $w['start_time'], $w['end_time'],
                    $status, $total, $pieces, $created->format('Y-m-d H:i:s'), $status === 'cancelled' ? $created->modify('+5 hours')->format('Y-m-d H:i:s') : null, $source,
                ]);
                $id = (int) $pdo->lastInsertId();
                Database::run($pdo, 'UPDATE reservations SET number = ? WHERE id = ?', [$id + \Bakery\Reservations\ReservationRepository::NUMBER_OFFSET, $id]);
                foreach ($lines as [$p, $qty]) {
                    Database::run($pdo, 'INSERT INTO reservation_items (reservation_id, product_id, product_name_snapshot, unit_price_snapshot, qty) VALUES (?, ?, ?, ?, ?)', [
                        $id, $p['id'], $p['name'], $p['price_czk'], $qty,
                    ]);
                }
                $orders++;
            }
        }
        $this->getOutput()->writeln("Demo history: {$orders} past orders, " . count(self::PEOPLE) . ' customers.');
    }
}
