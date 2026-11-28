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
 * Demo reservations for the next open days (web + phone, a few confirmed, picked up and
 * cancelled ones), created through the real ReservationService so stock, windows,
 * deadlines, history and E02/E07b e-mails (to Mailpit) are all consistent.
 * Only runs while there are no reservations; dev only.
 */
final class A5DemoReservationsSeeder extends AbstractSeed
{
    /** @return list<string> */
    public function getDependencies(): array
    {
        return ['A3OwnerSeeder', 'A4CatalogSeeder'];
    }

    public function run(): void
    {
        $config = Config::load(dirname(__DIR__, 2));
        if ($config->get('APP_ENV', 'prod') !== 'dev') {
            return;
        }
        $pdo = Database::connect($config);
        if ((int) Database::run($pdo, 'SELECT COUNT(*) FROM reservations')->fetchColumn() > 0) {
            return;
        }
        $services = new Services($config, $pdo);
        $owner = Database::run($pdo, "SELECT s.id, s.email, s.name FROM staff_users s JOIN roles r ON r.id = s.role_id WHERE r.slug = 'majitel' ORDER BY s.id LIMIT 1")->fetch();
        if (!is_array($owner)) {
            return;
        }
        $staff = new StaffSession(0, (int) $owner['id'], (string) $owner['email'], (string) $owner['name'], 'majitel', 'Majitel', [], '', false);
        $calendar = $services->calendar();
        $products = Database::all($pdo, 'SELECT id FROM products WHERE deleted_at IS NULL AND visible_on_web = 1 ORDER BY id');
        $ids = array_map(static fn(array $p): int => (int) $p['id'], $products);
        $people = [
            ['Jana Nováková', 'jana.novakova@example.cz', '601 111 222'], ['Petr Dvořák', 'petr.dvorak@example.cz', null],
            ['Eva Malá', 'eva.mala@example.cz', '602 333 444'], ['Tomáš Černý', null, '777 555 666'],
            ['Lucie Veselá', 'lucie.vesela@example.cz', null], ['Karel Horák', null, '608 777 888'],
            ['Marie Králová', 'marie.kralova@example.cz', '723 999 000'], ['Ondřej Pokorný', 'ondrej.pokorny@example.cz', null],
        ];
        mt_srand(946);
        $made = 0;
        $cancelled = false;
        $day = $calendar->today();
        for ($d = 0; $d < 8 && $made < 30; $d++, $day = $day->modify('+1 day')) {
            if (!$calendar->openState($day)['open']) {
                continue;
            }
            $windows = $calendar->windows($day);
            foreach (array_slice($people, 0, 4 + $d % 4) as $i => [$name, $email, $phone]) {
                $baked = array_keys(array_filter($services->stock()->forDay($day, $ids), static fn(array $p): bool => $p['baked'] && ($p['remaining'] ?? 99) > 4));
                if ($baked === []) {
                    break;
                }
                $items = [];
                foreach ((array) array_rand(array_flip($baked), min(count($baked), 1 + mt_rand(0, 2))) as $productId) {
                    $items[] = ['productId' => (int) $productId, 'qty' => 1 + mt_rand(0, 3)];
                }
                $body = [
                    'date' => $day->format('Y-m-d'),
                    'windowId' => $windows[$i % count($windows)]['id'],
                    'items' => $items,
                    'customer' => ['name' => $name, 'email' => $email, 'phone' => $phone],
                    'allowWindowOverbook' => true,
                ];
                $web = $email !== null && $calendar->isBookable($day);
                try {
                    $created = $services->reservations()->create($body, $web ? null : $staff, '127.0.0.1', null)['body']['reservation'];
                } catch (ApiError) {
                    continue; // sold out or not baked that day: skip this one
                }
                $made++;
                $id = (int) Database::run($pdo, 'SELECT id FROM reservations WHERE number = ?', [$created['number']])->fetchColumn();
                if ($d === 0 && $i < 2) {
                    $services->reservationStatus()->handOver($id, $staff, '127.0.0.1');
                } elseif ($i === 1) {
                    $services->reservationStatus()->confirm($id, $staff, '127.0.0.1');
                } elseif ($i === 2 && $web && !$cancelled) {
                    $cancelled = true;
                    $services->reservationCancel()->cancelByCustomer((int) $created['number'], (string) $created['token'], '127.0.0.1', static fn(): array => []);
                }
            }
        }
        $this->getOutput()->writeln("Demo reservations: {$made} (today " . $calendar->today()->format('Y-m-d') . ', ' . PickupCalendar::TZ . ')');
    }
}
