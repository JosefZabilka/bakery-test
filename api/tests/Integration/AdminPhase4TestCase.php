<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Support\Database;

/** Shop + customer fixture with helpers to place orders straight into the DB (phase 4 tests). */
abstract class AdminPhase4TestCase extends CustomerTestCase
{
    /** Signs in a fresh staff user of $role in a fresh cookie jar. */
    protected function loginAs(string $role): int
    {
        $email = $role . '-' . bin2hex(random_bytes(3)) . '@test.cz';
        $id = $this->createStaff($email, 'heslo-' . $role . '-1', $role);
        $this->newBrowser();
        self::assertSame(200, $this->login($email, 'heslo-' . $role . '-1')->getStatusCode());

        return $id;
    }

    protected function loginOwner(): void
    {
        $this->newBrowser();
        self::assertSame(200, $this->login()->getStatusCode());
    }

    protected function customerRow(string $name, ?string $email, ?string $phone = null, string $created = '2026-01-10 09:00:00'): int
    {
        Database::run($this->pdo, 'INSERT INTO customers (name, email, phone, created_at) VALUES (?, ?, ?, ?)', [$name, $email, $phone, $created]);

        return (int) $this->pdo->lastInsertId();
    }

    /** A registered customer (account row) without going through HTTP. */
    protected function accountFor(int $customerId, string $email, string $created = '2026-02-01 08:00:00'): int
    {
        Database::run($this->pdo, 'INSERT INTO customer_accounts (customer_id, email, password_hash, created_at) VALUES (?, ?, ?, ?)', [
            $customerId, $email, password_hash('x', PASSWORD_DEFAULT), $created,
        ]);

        return (int) $this->pdo->lastInsertId();
    }

    /**
     * An order placed straight into the DB.
     *
     * @param list<array{0: int, 1: int, 2?: int}> $items [productId, qty, unit price]
     * @param array<string, mixed> $extra column overrides
     */
    protected function order(int $customerId, string $pickupDate, array $items, string $status = 'confirmed', array $extra = []): int
    {
        $total = 0;
        $pieces = 0;
        foreach ($items as $i => $item) {
            $price = $item[2] ?? (int) Database::run($this->pdo, 'SELECT price_czk FROM products WHERE id = ?', [$item[0]])->fetchColumn();
            $items[$i][2] = $price;
            $total += $price * $item[1];
            $pieces += $item[1];
        }
        $c = Database::run($this->pdo, 'SELECT name, email, phone FROM customers WHERE id = ?', [$customerId])->fetch();
        \assert(is_array($c));
        $row = $extra + [
            'customer_id' => $customerId, 'customer_name' => $c['name'], 'customer_email' => $c['email'], 'customer_phone' => $c['phone'],
            'channel' => 'web', 'fulfilment' => 'pickup', 'pickup_date' => $pickupDate, 'window_id' => 1,
            'window_start' => '07:00:00', 'window_end' => '09:00:00', 'status' => $status, 'total_czk' => $total, 'item_count' => $pieces,
            'note' => null, 'created_at' => $pickupDate . ' 06:00:00',
            'cancelled_at' => $status === 'cancelled' ? $pickupDate . ' 05:00:00' : null,
            'cancel_source' => $status === 'cancelled' ? 'staff' : null,
        ];
        $cols = array_keys($row);
        Database::run($this->pdo, 'INSERT INTO reservations (' . implode(', ', $cols) . ') VALUES (' . Database::placeholders($cols) . ')', array_values($row));
        $id = (int) $this->pdo->lastInsertId();
        Database::run($this->pdo, 'UPDATE reservations SET number = id + 2400 WHERE id = ?', [$id]);
        foreach ($items as $item) {
            $name = (string) Database::run($this->pdo, 'SELECT name FROM products WHERE id = ?', [$item[0]])->fetchColumn();
            Database::run($this->pdo, 'INSERT INTO reservation_items (reservation_id, product_id, product_name_snapshot, unit_price_snapshot, qty) VALUES (?, ?, ?, ?, ?)', [
                $id, $item[0], $name, $item[2], $item[1],
            ]);
        }

        return $id;
    }

    /** @return array<string, mixed> */
    protected function getJson(string $path, int $status = 200): array
    {
        $response = $this->request('GET', $path);
        self::assertSame($status, $response->getStatusCode(), $path . ': ' . (string) $response->getBody());

        return $this->json($response);
    }

    /**
     * @param array<string, mixed>|null $body
     * @return array<string, mixed>
     */
    protected function send(string $method, string $path, ?array $body, int $status): array
    {
        $response = $this->request($method, $path, $body);
        self::assertSame($status, $response->getStatusCode(), $method . ' ' . $path . ': ' . (string) $response->getBody());

        return $this->json($response);
    }
}
