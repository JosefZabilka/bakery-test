<?php

declare(strict_types=1);

use Bakery\Auth\StaffSession;
use Bakery\Http\ApiError;
use Bakery\Pickup\PickupCalendar;
use Bakery\Services;
use Bakery\Support\Config;
use Bakery\Support\Database;
use Phinx\Seed\AbstractSeed;

/**
 * Phase 5 demo (dev only, each step only when missing): the workshop PIN (WORKSHOP_DEMO_PIN,
 * default 2580), two free baker names, and a large phone order on the next open day split
 * into two parts, so Výroba, Velké objednávky and the workshop app have something to show.
 * Goes through the real services (stock, history, E02 to Mailpit).
 */
final class A8DemoProductionSeeder extends AbstractSeed
{
    /** @return list<string> */
    public function getDependencies(): array
    {
        return ['A3OwnerSeeder', 'A4CatalogSeeder', 'A5DemoReservationsSeeder'];
    }

    public function run(): void
    {
        $config = Config::load(dirname(__DIR__, 2));
        if ($config->get('APP_ENV', 'prod') !== 'dev') {
            return;
        }
        $pdo = Database::connect($config);
        $services = new Services($config, $pdo);
        $owner = Database::run($pdo, "SELECT s.id, s.email, s.name FROM staff_users s JOIN roles r ON r.id = s.role_id WHERE r.slug = 'majitel' ORDER BY s.id LIMIT 1")->fetch();
        if (!is_array($owner)) {
            return;
        }
        $staff = new StaffSession(0, (int) $owner['id'], (string) $owner['email'], (string) $owner['name'], 'majitel', 'Majitel', [], '', false);

        if (Database::run($pdo, 'SELECT 1 FROM workshop_devices WHERE pin_hash IS NOT NULL')->fetch() === false) {
            $services->workshop()->setPin(['pin' => $config->get('WORKSHOP_DEMO_PIN', '2580')], $staff, '127.0.0.1');
        }
        if (Database::run($pdo, 'SELECT 1 FROM bakers WHERE staff_user_id IS NULL')->fetch() === false) {
            $services->workshop()->saveBakers(['names' => ['Honza', 'Marie']], $staff, '127.0.0.1');
        }
        if (Database::run($pdo, 'SELECT 1 FROM order_parts')->fetch() !== false) {
            return;
        }

        $calendar = $services->calendar();
        $rules = $calendar->rules();
        $ids = array_values(array_map('intval', Database::run($pdo, 'SELECT id FROM products WHERE deleted_at IS NULL ORDER BY id')->fetchAll(\PDO::FETCH_COLUMN)));
        $day = $calendar->today();
        for ($d = 0; $d < 8; $d++, $day = $day->modify('+1 day')) {
            $windows = $calendar->openState($day)['open'] ? $calendar->windows($day) : [];
            $last = $windows === [] ? null : $windows[count($windows) - 1];
            if ($last === null || PickupCalendar::at($day, 0, (string) $last['end']) <= $services->clock->now()) {
                continue; // closed, or today's windows are over
            }
            $items = [];
            $pieces = 0;
            foreach ($services->stock()->forDay($day, $ids) as $productId => $p) {
                $qty = min(30, $p['remaining'] ?? 30);
                if ($p['baked'] && $qty >= 5 && count($items) < 3) {
                    $items[] = ['productId' => (int) $productId, 'qty' => $qty];
                    $pieces += $qty;
                }
            }
            if (count($items) < 2 || $pieces < $rules->largeOrderMinQty) {
                continue;
            }
            try {
                $created = $services->reservations()->create([
                    'date' => $day->format('Y-m-d'),
                    'windowId' => $last['id'],
                    'items' => $items,
                    'customer' => ['name' => 'Mateřská škola Lipová', 'email' => 'skolka@example.cz', 'phone' => '601 555 777'],
                    'note' => 'Bez sezamu – alergie v jedné třídě',
                    'allowWindowOverbook' => true,
                ], $staff, '127.0.0.1', null)['body']['reservation'];
            } catch (ApiError) {
                continue;
            }
            $id = (int) Database::run($pdo, 'SELECT id FROM reservations WHERE number = ?', [$created['number']])->fetchColumn();
            $rows = Database::all($pdo, 'SELECT id, qty FROM reservation_items WHERE reservation_id = ? ORDER BY id', [$id]);
            $first = $rows[0];
            $half = intdiv((int) $first['qty'], 2);
            $honza = Database::run($pdo, "SELECT id FROM bakers WHERE name = 'Honza'")->fetchColumn();
            $services->orderParts()->replace($id, ['parts' => [
                ['name' => 'Ranní várka', 'dueTime' => '06:30', 'bakerId' => $honza === false ? null : (int) $honza,
                    'items' => [['itemId' => (int) $first['id'], 'qty' => $half]]],
                ['name' => 'Dopolední várka', 'dueTime' => '09:00',
                    'items' => [['itemId' => (int) $first['id'], 'qty' => (int) $first['qty'] - $half],
                        ...array_map(static fn(array $r): array => ['itemId' => (int) $r['id']], array_slice($rows, 1))]],
            ]], $staff, '127.0.0.1', $rules);

            return;
        }
    }
}
