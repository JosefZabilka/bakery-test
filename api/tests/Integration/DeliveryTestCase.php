<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Support\Database;

/**
 * The test shop with delivery on: minimum 500 Kč, fee 99 Kč, free from 1 000 Kč, order by 18:00
 * the day before. Slots on Saturday 9–10 (2 places) and 10–11 (1 place) and on Sunday 9–10.
 * «Kam vozíme»: 110 00 Praha 1, 120 00 Praha 2, 150 00 Praha 5. Rohlík costs 5 Kč, so 100 rolls
 * = the minimum.
 */
abstract class DeliveryTestCase extends AdminPhase4TestCase
{
    protected const SUN = '2026-11-29';

    protected function setUp(): void
    {
        parent::setUp();
        foreach ([
            'delivery_enabled' => '1', 'delivery_min_order_czk' => '500', 'delivery_fee_czk' => '99', 'delivery_free_from_czk' => '1000',
            'delivery_order_days_before' => '1', 'delivery_order_time' => '18:00', 'delivery_window_minutes' => '30',
            'delivery_reply_hours' => '2', 'delivery_cancel_days_before' => '1', 'delivery_cancel_time' => '12:00',
            // 100 rolls would be a large order by pieces; keep the large-order rules out of these tests.
            'large_order_min_qty' => '1000', 'large_order_min_total_czk' => '5000',
        ] as $key => $value) {
            $this->setSetting($key, $value);
        }
        $this->pdo->exec("INSERT INTO delivery_slots (weekday, start_time, end_time, capacity) VALUES (6, '09:00', '10:00', 2), (6, '10:00', '11:00', 1), (7, '09:00', '10:00', 2)");
        $this->pdo->exec("INSERT INTO delivery_zones (postcode, city, created_at) VALUES
            ('11000', 'Praha 1', UTC_TIMESTAMP()), ('12000', 'Praha 2', UTC_TIMESTAMP()), ('15000', 'Praha 5', UTC_TIMESTAMP())");
    }

    /** Id of the «Kam vozíme» row with this PSČ. */
    protected function areaId(string $postcode = '12000'): int
    {
        return (int) Database::run($this->pdo, 'SELECT id FROM delivery_zones WHERE postcode = ? ORDER BY id LIMIT 1', [$postcode])->fetchColumn();
    }

    protected function setSetting(string $key, string $value): void
    {
        Database::run($this->pdo, 'INSERT INTO settings (`key`, `value`) VALUES (?, ?) ON DUPLICATE KEY UPDATE `value` = ?', [$key, $value, $value]);
        $this->services->settings()->forget();
    }

    protected function slotId(string $date = self::SAT, string $start = '09:00'): int
    {
        $weekday = (int) (new \DateTimeImmutable($date))->format('N');

        return (int) Database::run($this->pdo, 'SELECT id FROM delivery_slots WHERE weekday = ? AND start_time = ? AND deleted_at IS NULL', [$weekday, $start . ':00'])->fetchColumn();
    }

    /**
     * @param array<string, mixed> $override top-level keys; `delivery` replaces the block
     * @return array<string, mixed>
     */
    protected function deliveryBody(array $override = [], int $rolls = 100): array
    {
        $date = $override['date'] ?? self::SAT;

        return $override + [
            'date' => $date,
            'fulfilment' => 'delivery',
            'items' => [['productId' => $this->roll, 'qty' => $rolls]],
            'customer' => ['name' => 'Jana Nováková', 'email' => 'jana@example.cz', 'phone' => '601 234 567'],
            'delivery' => [
                'areaId' => $this->areaId('12000'),
                'street' => 'Lipová',
                'houseNumber' => '12',
                'note' => 'Zvonek Nováková, 2. patro',
                'slotId' => $this->slotId($date),
            ],
        ];
    }

    /** @param array<string, mixed> $override */
    protected function submitDelivery(array $override = [], int $rolls = 100): \Psr\Http\Message\ResponseInterface
    {
        return $this->request('POST', '/api/v1/public/reservations', $this->deliveryBody($override, $rolls));
    }

    /**
     * @param array<string, mixed> $override
     * @return array<string, mixed> public view
     */
    protected function reserveDelivery(array $override = [], int $rolls = 100): array
    {
        $response = $this->submitDelivery($override, $rolls);
        self::assertSame(201, $response->getStatusCode(), (string) $response->getBody());

        return $this->json($response)['reservation'];
    }

    /**
     * @param list<mixed> $params
     * @return array<string, mixed>
     */
    protected function row(string $sql, array $params = []): array
    {
        $row = Database::run($this->pdo, $sql, $params)->fetch();
        self::assertIsArray($row);

        return $row;
    }

    /** @param list<mixed> $params */
    protected function value(string $sql, array $params = []): mixed
    {
        return Database::run($this->pdo, $sql, $params)->fetchColumn();
    }

    protected function idOf(int $number): int
    {
        return (int) Database::run($this->pdo, 'SELECT id FROM reservations WHERE number = ?', [$number])->fetchColumn();
    }
}
