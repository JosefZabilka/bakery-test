<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Support\Database;
use Psr\Http\Message\ResponseInterface;

/**
 * A small shop: open every day 7–18, two windows a day (7–9 for 3 reservations,
 * 9–11 for 2), and four products. The clock stands on Fri 27 Nov 2026 11:00 Prague.
 */
abstract class ShopTestCase extends DatabaseTestCase
{
    protected const SAT = '2026-11-28';
    protected int $bread;     // 89 Kč, limit 5, every day
    protected int $roll;      // 5 Kč, no limit, every day
    protected int $vanocka;   // 129 Kč, limit 10, Fri + Sat only
    protected int $hidden;    // 50 Kč, not on the web

    protected function setUp(): void
    {
        parent::setUp();
        $settings = [
            'order_cutoff' => '18:00', 'days_ahead' => '7', 'self_cancel_enabled' => '1',
            'self_cancel_days_before' => '1', 'self_cancel_time' => '18:00',
            'large_self_cancel_days_before' => '2', 'large_self_cancel_time' => '18:00',
            'large_order_min_qty' => '20', 'large_order_min_total_czk' => '1500',
        ];
        foreach ($settings as $key => $value) {
            Database::run($this->pdo, 'INSERT INTO settings (`key`, `value`) VALUES (?, ?)', [$key, $value]);
        }
        $this->pdo->exec("INSERT INTO product_categories (id, slug, name, sort) VALUES (1, 'chleb', 'Chléb', 0), (2, 'pecivo', 'Pečivo', 1), (3, 'vanocka', 'Vánočka', 2)");
        $this->bread = $this->product(1, 'Kváskový chléb', 89, 5, [1, 2, 3, 4, 5, 6, 7]);
        $this->roll = $this->product(2, 'Rohlík', 5, null, [1, 2, 3, 4, 5, 6, 7]);
        $this->vanocka = $this->product(3, 'Vánočka', 129, 10, [5, 6]);
        $this->hidden = $this->product(2, 'Skrytý', 50, null, [1, 2, 3, 4, 5, 6, 7], false);
        for ($weekday = 1; $weekday <= 7; $weekday++) {
            Database::run($this->pdo, 'INSERT INTO opening_hours (weekday, open_time, close_time) VALUES (?, ?, ?)', [$weekday, '07:00', '18:00']);
            Database::run($this->pdo, 'INSERT INTO pickup_windows (weekday, start_time, end_time, capacity) VALUES (?, ?, ?, ?), (?, ?, ?, ?)', [
                $weekday, '07:00', '09:00', 3, $weekday, '09:00', '11:00', 2,
            ]);
        }
    }

    /** @param list<int> $days */
    protected function product(int $category, string $name, int $price, ?int $limit, array $days, bool $visible = true): int
    {
        Database::run($this->pdo, 'INSERT INTO products (category_id, name, slug, price_czk, default_daily_limit, visible_on_web, created_at)
            VALUES (?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())', [$category, $name, 'p-' . bin2hex(random_bytes(4)), $price, $limit, $visible ? 1 : 0]);
        $id = (int) $this->pdo->lastInsertId();
        foreach ($days as $day) {
            Database::run($this->pdo, 'INSERT INTO product_baking_days (product_id, weekday) VALUES (?, ?)', [$id, $day]);
        }

        return $id;
    }

    protected function windowId(string $date, string $start = '07:00'): int
    {
        $weekday = (int) (new \DateTimeImmutable($date))->format('N');

        return (int) Database::run($this->pdo, 'SELECT id FROM pickup_windows WHERE weekday = ? AND start_time = ? AND deleted_at IS NULL', [$weekday, $start . ':00'])->fetchColumn();
    }

    /**
     * @param array<string, mixed> $override
     * @return array<string, mixed>
     */
    protected function body(array $override = []): array
    {
        return $override + [
            'date' => self::SAT,
            'windowId' => $this->windowId($override['date'] ?? self::SAT),
            'items' => [['productId' => $this->bread, 'qty' => 1]],
            'customer' => ['name' => 'Jana Nováková', 'email' => 'jana@example.cz', 'phone' => '601 234 567'],
        ];
    }

    /** @param array<string, mixed> $override */
    protected function submit(array $override = [], ?string $key = null): ResponseInterface
    {
        return $this->request('POST', '/api/v1/public/reservations', $this->body($override), $key === null ? [] : ['Idempotency-Key' => $key]);
    }

    /**
     * @param array<string, mixed> $override
     * @return array<string, mixed> the created reservation (public view)
     */
    protected function reserve(array $override = []): array
    {
        $response = $this->submit($override);
        self::assertSame(201, $response->getStatusCode(), (string) $response->getBody());

        return $this->json($response)['reservation'];
    }

    protected function remaining(int $productId, string $date = self::SAT): ?int
    {
        foreach ($this->json($this->request('GET', '/api/v1/public/products?date=' . $date))['products'] as $p) {
            if ($p['id'] === $productId) {
                return $p['remaining'];
            }
        }
        self::fail('Product not offered');
    }

    protected function setClockPrague(string $local): void
    {
        $this->clock = new \Bakery\Tests\Support\FrozenClock(
            (new \DateTimeImmutable($local, new \DateTimeZone('Europe/Prague')))->setTimezone(new \DateTimeZone('UTC'))->format('Y-m-d H:i:s'),
        );
        $this->services = new \Bakery\Services($this->config(), $this->pdo, $this->clock, $this->mailer);
        $this->app = \Bakery\AppFactory::create($this->services);
    }

    /** @return list<array<string, mixed>> */
    protected function outbox(?string $template = null): array
    {
        return Database::all($this->pdo, 'SELECT * FROM email_outbox' . ($template === null ? '' : ' WHERE template = ?') . ' ORDER BY id', $template === null ? [] : [$template]);
    }
}
