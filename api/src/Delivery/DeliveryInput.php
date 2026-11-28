<?php

declare(strict_types=1);

namespace Bakery\Delivery;

use Bakery\Account\AccountService;

/** The `delivery` block of POST /public/reservations: address, driver note, slot. */
final class DeliveryInput
{
    public function __construct(
        public readonly string $street,
        public readonly string $city,
        public readonly string $postcode,
        public readonly ?string $note,
        public readonly int $slotId,
    ) {}

    /**
     * @param array<string, string> $fields validation errors are added as delivery.*
     */
    public static function parse(mixed $value, array &$fields): ?self
    {
        if (!is_array($value)) {
            $fields['delivery'] = 'Vyplňte adresu a čas doručení.';

            return null;
        }
        $addressFields = [];
        $address = AccountService::address($value['address'] ?? null, $addressFields);
        foreach ($addressFields as $key => $message) {
            $fields['delivery.' . $key] = $message;
        }
        $note = $value['note'] ?? null;
        $note = is_string($note) ? trim(preg_replace('/\s+/u', ' ', $note) ?? '') : null;
        if ($note !== null && mb_strlen($note) > 300) {
            $fields['delivery.note'] = 'Poznámka pro řidiče může mít nejvýš 300 znaků.';
        }
        $slotId = $value['slotId'] ?? null;
        if (!is_int($slotId) || $slotId <= 0) {
            $fields['delivery.slotId'] = 'Vyberte čas doručení.';
        }
        if ($address === null || $addressFields !== [] || !is_int($slotId) || $slotId <= 0 || isset($fields['delivery.note'])) {
            return null;
        }

        return new self($address['street'], $address['city'], $address['postcode'], $note === '' ? null : $note, $slotId);
    }
}
