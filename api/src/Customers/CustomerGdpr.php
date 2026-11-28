<?php

declare(strict_types=1);

namespace Bakery\Customers;

use Bakery\Audit\AuditLog;
use Bakery\Auth\StaffSession;
use Bakery\Export\ExportStorage;
use Bakery\Http\ApiError;
use Bakery\Mail\EmailTemplates;
use Bakery\Support\Clock;
use Bakery\Support\Database;

/**
 * GDPR tools of Zákazníci (K10–K14): anonymise, delete (only with 0 orders) and the data
 * export. Anonymise wipes every place that holds the person's data and keeps the orders
 * (amounts, items, dates) for accounting and statistics under "Anonymizovaný zákazník #id".
 * The audit entries of these actions carry the customer id only.
 */
final class CustomerGdpr
{
    public const REDACTED_EMAIL = 'anonymizovano@invalid';

    public function __construct(
        private readonly \PDO $pdo,
        private readonly Clock $clock,
        private readonly CustomerAdminService $customers,
        private readonly ExportStorage $storage,
        private readonly AuditLog $audit,
    ) {}

    public static function anonymousName(int $id): string
    {
        return 'Anonymizovaný zákazník #' . $id;
    }

    /** @param array<string, mixed> $body {confirm_email} */
    public function anonymise(int $id, array $body, StaffSession $me, string $ip): void
    {
        Database::transaction($this->pdo, function () use ($id, $body, $me, $ip): void {
            $c = $this->customers->customer($id, true);
            if ($c['anonymised_at'] !== null) {
                throw new ApiError(409, 'already_anonymised', 'Zákazník už je anonymizovaný.');
            }
            $account = $this->account($id);
            $this->assertConfirmed($c, $account, $body);
            $emails = $this->emails($c, $account);
            $now = $this->clock->nowDb();
            $name = self::anonymousName($id);

            // Orders stay (accounting, statistics); contact data and free texts go.
            $reservationIds = $this->reservationIds($id, $emails);
            if ($reservationIds !== []) {
                $in = Database::placeholders($reservationIds);
                Database::run($this->pdo, "UPDATE reservations SET customer_name = ?, customer_email = NULL, customer_phone = NULL, note = NULL,
                    cancel_reason = CASE WHEN cancel_source = 'customer' THEN NULL ELSE cancel_reason END, customer_id = ?
                    WHERE id IN ({$in})", [$name, $id, ...$reservationIds]);
                $this->scrubAudit($reservationIds, $name);
                // Part names are typed by staff and may name the customer ("Svatba Novákových").
                Database::run($this->pdo, "UPDATE order_parts SET name = CONCAT('Část ', sort + 1) WHERE reservation_id IN ({$in})", $reservationIds);
                // Stored replies of idempotent submits hold the order with the contact data.
                foreach (Database::run($this->pdo, "SELECT number FROM reservations WHERE id IN ({$in})", $reservationIds)->fetchAll(\PDO::FETCH_COLUMN) as $number) {
                    Database::run($this->pdo, 'DELETE FROM idempotency_keys WHERE response_body LIKE ?', ['%"number":' . (int) $number . '%']);
                }
            }
            $this->redactEmails($emails, $reservationIds);
            $this->forgetLogins($emails, $account);
            $this->storage->deleteCustomerExports($id);

            if ($account !== null) {
                $accountId = (int) $account['id'];
                Database::run($this->pdo, 'DELETE FROM customer_sessions WHERE account_id = ?', [$accountId]);
                Database::run($this->pdo, 'DELETE FROM email_verifications WHERE account_id = ?', [$accountId]);
                Database::run($this->pdo, 'DELETE FROM customer_addresses WHERE account_id = ?', [$accountId]);
                // The login e-mail is unique and NOT NULL: a placeholder that can never sign in.
                Database::run($this->pdo, 'UPDATE customer_accounts SET email = ?, password_hash = NULL, email_verified_at = NULL, closed_at = ?, updated_at = ? WHERE id = ?', [
                    'anonymized-' . $accountId . '@invalid', $now, $now, $accountId,
                ]);
            }
            Database::run($this->pdo, 'UPDATE customers SET name = ?, email = NULL, phone = NULL, staff_note = NULL, anonymised_at = ?, anonymised_by = ?, updated_at = ? WHERE id = ?', [
                $name, $now, $me->userId, $now, $id,
            ]);
            $this->audit->record($me->userId, 'customer.anonymise', 'customer', $id, null, ['orders' => count($reservationIds)], $ip);
        });
    }

    /** @param array<string, mixed> $body {confirm_email} */
    public function delete(int $id, array $body, StaffSession $me, string $ip): void
    {
        Database::transaction($this->pdo, function () use ($id, $body, $me, $ip): void {
            $c = $this->customers->customer($id, true);
            $account = $this->account($id);
            $emails = $this->emails($c, $account);
            if ($this->reservationIds($id, $emails) !== []) {
                throw new ApiError(409, 'has_orders', 'Zákazník má objednávky, smazat úplně ho nejde. Použijte anonymizaci.');
            }
            $this->assertConfirmed($c, $account, $body);
            $this->redactEmails($emails, []);
            $this->forgetLogins($emails, $account);
            $this->storage->deleteCustomerExports($id);
            if ($account !== null) {
                // Sessions, verifications and addresses go with it (ON DELETE CASCADE).
                Database::run($this->pdo, 'DELETE FROM customer_accounts WHERE id = ?', [$account['id']]);
            }
            Database::run($this->pdo, 'DELETE FROM customers WHERE id = ?', [$id]);
            $this->audit->record($me->userId, 'customer.delete', 'customer', $id, null, null, $ip);
        });
    }

    /**
     * Everything stored about the customer, for the GDPR export (K12–K14).
     *
     * @return array<string, list<array<string, mixed>>|array<string, mixed>>
     */
    public function exportData(int $id): array
    {
        $c = $this->customers->customer($id);
        $account = $this->account($id);
        $emails = $this->emails($c, $account);
        $reservationIds = $this->reservationIds($id, $emails);
        $orders = [];
        $items = [];
        if ($reservationIds !== []) {
            $in = Database::placeholders($reservationIds);
            foreach (Database::all($this->pdo, "SELECT number, created_at, pickup_date, window_start, window_end, channel, fulfilment, status,
                    customer_name, customer_email, customer_phone, note, total_czk, item_count, cancelled_at, cancel_source, cancel_reason
                FROM reservations WHERE id IN ({$in}) ORDER BY pickup_date, number", $reservationIds) as $r) {
                $orders[] = [
                    'cislo' => (int) $r['number'],
                    'vytvoreno' => self::utc($r['created_at']),
                    'na_den' => $r['pickup_date'],
                    'okno' => substr((string) $r['window_start'], 0, 5) . '–' . substr((string) $r['window_end'], 0, 5),
                    'kanal' => $r['channel'],
                    'zpusob' => $r['fulfilment'],
                    'stav' => $r['status'],
                    'jmeno' => $r['customer_name'],
                    'email' => $r['customer_email'],
                    'telefon' => $r['customer_phone'],
                    'poznamka' => $r['note'],
                    'castka_kc' => (int) $r['total_czk'],
                    'kusu' => (int) $r['item_count'],
                    'zruseno' => self::utc($r['cancelled_at']),
                    'zrusil' => $r['cancel_source'],
                    'duvod_zruseni' => $r['cancel_reason'],
                ];
            }
            foreach (Database::all($this->pdo, "SELECT r.number, i.product_name_snapshot, i.unit_price_snapshot, i.qty
                FROM reservation_items i JOIN reservations r ON r.id = i.reservation_id WHERE r.id IN ({$in}) ORDER BY r.pickup_date, r.number, i.id", $reservationIds) as $i) {
                $items[] = [
                    'cislo_objednavky' => (int) $i['number'],
                    'produkt' => $i['product_name_snapshot'],
                    'cena_za_kus_kc' => (int) $i['unit_price_snapshot'],
                    'kusu' => (int) $i['qty'],
                    'celkem_kc' => (int) $i['unit_price_snapshot'] * (int) $i['qty'],
                ];
            }
        }
        $addresses = $account === null ? [] : array_map(static fn(array $a): array => [
            'ulice' => $a['street'], 'mesto' => $a['city'], 'psc' => $a['postcode'], 'poznamka' => $a['note'],
            'vychozi' => (bool) $a['is_default'], 'vytvoreno' => self::utc($a['created_at']),
        ], Database::all($this->pdo, 'SELECT street, city, postcode, note, is_default, created_at FROM customer_addresses WHERE account_id = ? ORDER BY id', [$account['id']]));
        $mails = [];
        if ($emails !== []) {
            foreach (Database::all($this->pdo, 'SELECT template, subject, status, created_at, sent_at FROM email_outbox WHERE to_email IN (' . Database::placeholders($emails) . ') ORDER BY id', $emails) as $m) {
                $mails[] = [
                    'sablona' => EmailTemplates::name((string) $m['template']),
                    'predmet' => $m['subject'],
                    'stav' => $m['status'],
                    'vytvoreno' => self::utc($m['created_at']),
                    'odeslano' => self::utc($m['sent_at']),
                ];
            }
        }

        return [
            'profil' => [
                'cislo_zakaznika' => (int) $c['id'],
                'jmeno' => $c['name'],
                'email' => $c['email'],
                'telefon' => $c['phone'],
                'zakaznikem_od' => self::utc($c['created_at']),
                'ucet_zalozen' => $account === null ? null : self::utc($account['created_at']),
                'email_overen' => $account === null ? null : self::utc($account['email_verified_at']),
                'naposledy_prihlasen' => $account === null ? null : self::utc($account['last_login_at']),
                'blokovan' => $account === null ? null : self::utc($account['blocked_at']),
                'poznamka_prodejny' => $c['staff_note'],
                // Terms are accepted with each sign-up/order; no separate consent records exist.
                'souhlasy' => 'Obchodní podmínky a zásady ochrany osobních údajů přijaty při registraci a při každé objednávce; samostatné souhlasy (např. marketing) neukládáme.',
            ],
            'adresy' => $addresses,
            'objednavky' => $orders,
            'polozky_objednavek' => $items,
            'emaily' => $mails,
        ];
    }

    /** @return array<string, mixed>|null */
    private function account(int $customerId): ?array
    {
        $a = Database::run($this->pdo, 'SELECT id, email, created_at, email_verified_at, last_login_at, blocked_at, closed_at FROM customer_accounts WHERE customer_id = ? FOR UPDATE', [$customerId])->fetch();

        return is_array($a) ? $a : null;
    }

    /**
     * @param array<string, mixed> $c
     * @param array<string, mixed>|null $account
     * @return list<string>
     */
    private function emails(array $c, ?array $account): array
    {
        $emails = [];
        foreach ([$c['email'] ?? null, $account['email'] ?? null] as $e) {
            if (is_string($e) && $e !== '' && !str_ends_with($e, '@invalid')) {
                $emails[mb_strtolower($e)] = true;
            }
        }

        return array_keys($emails);
    }

    /**
     * Typed confirmation: the customer's e-mail (or the customer number when there is none).
     *
     * @param array<string, mixed> $c
     * @param array<string, mixed>|null $account
     * @param array<string, mixed> $body
     */
    private function assertConfirmed(array $c, ?array $account, array $body): void
    {
        $typed = $body['confirm_email'] ?? $body['confirmEmail'] ?? '';
        $typed = is_string($typed) ? mb_strtolower(trim($typed)) : '';
        $emails = $this->emails($c, $account);
        $ok = $emails === [] ? $typed === (string) $c['id'] : in_array($typed, $emails, true);
        if (!$ok) {
            throw ApiError::validation(['confirm_email' => $emails === [] ? 'Opište číslo zákazníka.' : 'Opište e-mail zákazníka přesně.']);
        }
    }

    /**
     * Reservations of the customer: filed under it, or made with its e-mail (Q11).
     *
     * @param list<string> $emails
     * @return list<int>
     */
    private function reservationIds(int $id, array $emails): array
    {
        $sql = 'SELECT id FROM reservations WHERE customer_id = ?';
        $params = [$id];
        if ($emails !== []) {
            $sql .= ' OR customer_email IN (' . Database::placeholders($emails) . ')';
            array_push($params, ...$emails);
        }

        return array_values(array_map('intval', Database::run($this->pdo, $sql . ' FOR UPDATE', $params)->fetchAll(\PDO::FETCH_COLUMN)));
    }

    /**
     * Outbox + log: recipient, name and bodies redacted; unsent ones never leave.
     *
     * @param list<string> $emails
     * @param list<int> $reservationIds
     */
    private function redactEmails(array $emails, array $reservationIds): void
    {
        $or = [];
        $params = [];
        if ($emails !== []) {
            $or[] = 'to_email IN (' . Database::placeholders($emails) . ')';
            array_push($params, ...$emails);
        }
        if ($reservationIds !== []) {
            $refs = array_map(static fn(int $r): string => 'reservation:' . $r, $reservationIds);
            $or[] = 'ref IN (' . Database::placeholders($refs) . ')';
            array_push($params, ...$refs);
        }
        if ($or === []) {
            return;
        }
        $ids = array_values(array_map('intval', Database::run($this->pdo, 'SELECT id FROM email_outbox WHERE ' . implode(' OR ', $or) . ' FOR UPDATE', $params)->fetchAll(\PDO::FETCH_COLUMN)));
        if ($ids === []) {
            return;
        }
        $in = Database::placeholders($ids);
        Database::run($this->pdo, "UPDATE email_outbox SET to_email = ?, to_name = NULL, subject = '[anonymizováno]', html_body = '', text_body = '', last_error = NULL,
            status = CASE WHEN status IN ('pending', 'sending') THEN 'cancelled' ELSE status END WHERE id IN ({$in})", [self::REDACTED_EMAIL, ...$ids]);
        Database::run($this->pdo, "UPDATE email_log SET message = NULL WHERE outbox_id IN ({$in})", $ids);
    }

    /**
     * @param list<string> $emails
     * @param array<string, mixed>|null $account
     */
    private function forgetLogins(array $emails, ?array $account): void
    {
        if ($emails !== []) {
            $in = Database::placeholders($emails);
            Database::run($this->pdo, "DELETE FROM login_attempts WHERE scope = 'customer' AND email IN ({$in})", $emails);
            // Stored replies of idempotent submits hold the order with the contact data.
            foreach ($emails as $e) {
                Database::run($this->pdo, 'DELETE FROM idempotency_keys WHERE response_body LIKE ?', ['%' . addcslashes(json_encode($e, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR), '%_\\') . '%']);
            }
        }
        if ($account !== null) {
            Database::run($this->pdo, "DELETE FROM password_resets WHERE purpose = 'customer' AND subject_id = ?", [$account['id']]);
        }
    }

    /**
     * Audit entries of the customer's reservations keep what changed but lose the contact
     * data and free texts (customer block: name/e-mail/phone; note; customer's cancel reason).
     *
     * @param list<int> $reservationIds
     */
    private function scrubAudit(array $reservationIds, string $name): void
    {
        $ids = array_map('strval', $reservationIds);
        $rows = Database::all($this->pdo, "SELECT id, before_json, after_json FROM audit_log WHERE entity_type = 'reservation' AND entity_id IN (" . Database::placeholders($ids) . ') FOR UPDATE', $ids);
        foreach ($rows as $row) {
            $scrub = static function (mixed $json) use ($name): ?string {
                if ($json === null) {
                    return null;
                }
                $data = json_decode((string) $json, true);
                if (!is_array($data)) {
                    return null;
                }
                if (isset($data['customer']) && is_array($data['customer'])) {
                    $data['customer'] = ['id' => $data['customer']['id'] ?? null, 'name' => $name, 'email' => null, 'phone' => null];
                }
                foreach (['note', 'customerName', 'customerEmail', 'customerPhone'] as $key) {
                    if (array_key_exists($key, $data)) {
                        $data[$key] = null;
                    }
                }
                if (($data['cancelSource'] ?? null) === 'customer' && array_key_exists('cancelReason', $data)) {
                    $data['cancelReason'] = null;
                }
                if (isset($data['parts']) && is_array($data['parts'])) {
                    foreach ($data['parts'] as $n => $part) {
                        if (is_array($part)) {
                            $data['parts'][$n]['name'] = 'Část ' . ((int) $n + 1);
                        }
                    }
                }

                return json_encode($data, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
            };
            Database::run($this->pdo, 'UPDATE audit_log SET before_json = ?, after_json = ? WHERE id = ?', [$scrub($row['before_json']), $scrub($row['after_json']), $row['id']]);
        }
    }

    private static function utc(mixed $value): ?string
    {
        return $value === null ? null : (new \DateTimeImmutable((string) $value, new \DateTimeZone('UTC')))->setTimezone(new \DateTimeZone('Europe/Prague'))->format(DATE_ATOM);
    }
}
