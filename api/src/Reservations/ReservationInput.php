<?php

declare(strict_types=1);

namespace Bakery\Reservations;

use Bakery\Delivery\DeliveryInput;
use Bakery\Http\ApiError;
use Bakery\Pickup\PickupCalendar;

/** Validated body of a reservation create/edit. */
final class ReservationInput
{
    /** @param list<array{productId: int, qty: int}> $items */
    public function __construct(
        public readonly \DateTimeImmutable $date,
        public readonly int $windowId,
        public readonly array $items,
        public readonly string $name,
        public readonly ?string $email,
        public readonly ?string $phone,
        public readonly ?string $note,
        public readonly bool $allowWindowOverbook,
        public readonly string $fulfilment = 'pickup',
        public readonly ?DeliveryInput $delivery = null,
    ) {}

    public function isDelivery(): bool
    {
        return $this->fulfilment === 'delivery';
    }

    /** @param array<string, mixed> $body */
    public static function fromBody(array $body, bool $web): self
    {
        $fields = [];
        try {
            $date = PickupCalendar::parseDate($body['date'] ?? null);
        } catch (ApiError $e) {
            $fields += $e->fields;
            $date = new \DateTimeImmutable('1970-01-01');
        }
        $fulfilment = $body['fulfilment'] ?? 'pickup';
        $delivery = null;
        if (!in_array($fulfilment, ['pickup', 'delivery'], true)) {
            $fields['fulfilment'] = 'Způsob je pickup nebo delivery.';
            $fulfilment = 'pickup';
        } elseif ($fulfilment === 'delivery' && !$web) {
            $fields['fulfilment'] = 'Žádost o doručení zatím posílá jen web.';
        } elseif ($fulfilment === 'delivery') {
            $delivery = DeliveryInput::parse($body['delivery'] ?? null, $fields);
        }
        // A delivery has a slot instead of a pickup window.
        $windowId = $fulfilment === 'delivery' ? 0 : ($body['windowId'] ?? null);
        if ($fulfilment === 'pickup' && (!is_int($windowId) || $windowId <= 0)) {
            $fields['windowId'] = 'Vyberte čas vyzvednutí.';
        }
        $items = [];
        try {
            $items = Cart::parse($body['items'] ?? null);
        } catch (ApiError $e) {
            $fields += $e->fields;
        }
        $customer = is_array($body['customer'] ?? null) ? $body['customer'] : [];
        [$name, $email, $phone, $contactFields] = self::contact($customer, $web);
        $fields += $contactFields;
        $note = self::note($body['note'] ?? null, $fields);
        if ($fields !== []) {
            throw ApiError::validation($fields);
        }
        \assert(is_int($windowId));

        return new self($date, $windowId, $items, $name, $email, $phone, $note, !$web && ($body['allowWindowOverbook'] ?? false) === true, $fulfilment, $delivery);
    }

    /**
     * @param array<mixed> $customer
     * @return array{0: string, 1: string|null, 2: string|null, 3: array<string, string>}
     */
    public static function contact(array $customer, bool $web): array
    {
        $fields = [];
        $name = is_string($customer['name'] ?? null) ? trim(preg_replace('/\s+/u', ' ', $customer['name']) ?? '') : '';
        if (mb_strlen($name) < 2) {
            $fields['customer.name'] = 'Vyplňte jméno a příjmení.';
        } elseif (mb_strlen($name) > 120) {
            $fields['customer.name'] = 'Jméno je příliš dlouhé.';
        }
        $email = is_string($customer['email'] ?? null) ? mb_strtolower(trim($customer['email'])) : '';
        if ($email === '') {
            $email = null;
            if ($web) {
                $fields['customer.email'] = 'Vyplňte e-mail, pošleme na něj potvrzení.';
            }
        } elseif (mb_strlen($email) > 190 || filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
            $fields['customer.email'] = 'Zadejte e-mail ve tvaru jmeno@domena.cz.';
        }
        $rawPhone = is_string($customer['phone'] ?? null) ? trim($customer['phone']) : '';
        $phone = null;
        if ($rawPhone !== '') {
            $phone = Customers::normalizePhone($rawPhone);
            if ($phone === null) {
                $fields['customer.phone'] = 'Zadejte telefon ve tvaru 601 234 567.';
            }
        } elseif (!$web && $email === null && !isset($fields['customer.email'])) {
            $fields['customer.phone'] = 'Vyplňte telefon nebo e-mail.';
        }

        return [$name, $email, $phone, $fields];
    }

    /** @param array<string, string> $fields */
    public static function note(mixed $value, array &$fields): ?string
    {
        if ($value === null || $value === '') {
            return null;
        }
        if (!is_string($value) || mb_strlen(trim($value)) > 500) {
            $fields['note'] = 'Poznámka může mít nejvýš 500 znaků.';

            return null;
        }

        return trim($value) === '' ? null : trim($value);
    }
}
