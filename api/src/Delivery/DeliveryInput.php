<?php

declare(strict_types=1);

namespace Bakery\Delivery;

/**
 * The `delivery` block of POST /public/reservations (T-1176): the area picked from «Kam vozíme»
 * (`areaId`, its PSČ and Obec come from the list), street, house number, driver note and slot.
 */
final class DeliveryInput
{
    public const NO_AREA = 'Vyberte obec, kam máme pečivo přivézt.';

    public function __construct(
        public readonly int $areaId,
        /** «Kounicova 42»: street and house number as stored on the request. */
        public readonly string $street,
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
        $text = static fn(string $key): string => is_string($value[$key] ?? null) ? trim(preg_replace('/\s+/u', ' ', $value[$key]) ?? '') : '';
        $before = count($fields);
        $areaId = $value['areaId'] ?? null;
        if (!is_int($areaId) || $areaId <= 0) {
            $fields['delivery.areaId'] = self::NO_AREA;
        }
        $street = $text('street');
        $number = $text('houseNumber');
        if ($street === '') {
            $fields['delivery.street'] = 'Doplňte ulici.';
        } elseif (mb_strlen($street) > 120) {
            $fields['delivery.street'] = 'Ulice může mít nejvýš 120 znaků.';
        }
        if ($number === '') {
            $fields['delivery.houseNumber'] = 'Doplňte číslo domu.';
        } elseif (mb_strlen($number) > 20) {
            $fields['delivery.houseNumber'] = 'Číslo domu může mít nejvýš 20 znaků.';
        }
        $note = $text('note');
        if (mb_strlen($note) > 300) {
            $fields['delivery.note'] = 'Poznámka pro řidiče může mít nejvýš 300 znaků.';
        }
        $slotId = $value['slotId'] ?? null;
        if (!is_int($slotId) || $slotId <= 0) {
            $fields['delivery.slotId'] = 'Vyberte čas doručení.';
        }
        if (count($fields) > $before || !is_int($areaId) || !is_int($slotId)) {
            return null;
        }

        return new self($areaId, $street . ' ' . $number, $note === '' ? null : $note, $slotId);
    }
}
