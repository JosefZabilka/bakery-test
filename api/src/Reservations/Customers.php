<?php

declare(strict_types=1);

namespace Bakery\Reservations;

use Bakery\Support\Database;

/** Guests and phone customers, matched by e-mail first, then phone. */
final class Customers
{
    public function __construct(private readonly \PDO $pdo) {}

    /** "+420601234567" from "601 234 567", "00420…", "+420 …"; null when it isn't a phone number. */
    public static function normalizePhone(string $phone): ?string
    {
        $phone = preg_replace('/[\s().\/-]/', '', $phone) ?? '';
        if ($phone === '') {
            return null;
        }
        if (str_starts_with($phone, '00')) {
            $phone = '+' . substr($phone, 2);
        }
        if (preg_match('/^\d{9}$/', $phone)) {
            $phone = '+420' . $phone;
        }

        return preg_match('/^\+\d{9,15}$/', $phone) ? $phone : null;
    }

    public function upsert(string $name, ?string $email, ?string $phone, string $nowDb): int
    {
        $row = null;
        if ($email !== null) {
            $row = Database::run($this->pdo, 'SELECT id FROM customers WHERE email = ? ORDER BY id LIMIT 1', [$email])->fetch();
        }
        if (!is_array($row) && $phone !== null) {
            $row = Database::run($this->pdo, 'SELECT id FROM customers WHERE phone = ? AND (email IS NULL OR ? IS NULL) ORDER BY id LIMIT 1', [$phone, $email])->fetch();
        }
        if (is_array($row)) {
            $id = (int) $row['id'];
            Database::run($this->pdo, 'UPDATE customers SET name = ?, email = COALESCE(?, email), phone = COALESCE(?, phone), updated_at = ? WHERE id = ?', [
                $name, $email, $phone, $nowDb, $id,
            ]);

            return $id;
        }
        Database::run($this->pdo, 'INSERT INTO customers (name, email, phone, created_at) VALUES (?, ?, ?, ?)', [$name, $email, $phone, $nowDb]);

        return (int) $this->pdo->lastInsertId();
    }

    /**
     * Known customers for the phone form (R07 prefill), with their last reservation.
     *
     * @return list<array<string, mixed>>
     */
    public function lookup(?string $email, ?string $phone): array
    {
        if ($email === null && $phone === null) {
            return [];
        }
        $rows = Database::all($this->pdo, 'SELECT c.id, c.name, c.email, c.phone,
                (SELECT COUNT(*) FROM reservations r WHERE r.customer_id = c.id) AS reservations,
                (SELECT MAX(r.pickup_date) FROM reservations r WHERE r.customer_id = c.id) AS last_pickup
            FROM customers c WHERE (? IS NOT NULL AND c.email = ?) OR (? IS NOT NULL AND c.phone = ?)
            ORDER BY c.id LIMIT 5', [$email, $email, $phone, $phone]);

        return array_map(static fn(array $r): array => [
            'id' => (int) $r['id'],
            'name' => $r['name'],
            'email' => $r['email'],
            'phone' => $r['phone'],
            'reservations' => (int) $r['reservations'],
            'lastPickupDate' => $r['last_pickup'],
        ], $rows);
    }
}
