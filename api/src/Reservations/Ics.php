<?php

declare(strict_types=1);

namespace Bakery\Reservations;

use Bakery\Pickup\PickupCalendar;
use Bakery\Support\CzechFormat;

/** "Přidat do kalendáře": one VEVENT for the pickup window (RFC 5545, UTC times). */
final class Ics
{
    /**
     * @param array<string, mixed> $row
     * @param array{shopName: string, address: string, phone: string, webUrl: string} $shop
     */
    public static function event(array $row, array $shop, \DateTimeImmutable $now): string
    {
        $date = (string) $row['pickup_date'];
        $utc = new \DateTimeZone('UTC');
        $start = (new \DateTimeImmutable($date . ' ' . $row['window_start'], PickupCalendar::tz()))->setTimezone($utc);
        $end = (new \DateTimeImmutable($date . ' ' . $row['window_end'], PickupCalendar::tz()))->setTimezone($utc);
        $esc = static fn(string $s): string => str_replace(['\\', ';', ',', "\n"], ['\\\\', '\;', '\\,', '\\n'], $s);
        $host = parse_url($shop['webUrl'], PHP_URL_HOST);
        $lines = [
            'BEGIN:VCALENDAR',
            'VERSION:2.0',
            'PRODID:-//' . self::ascii($shop['shopName']) . '//Rezervace//CS',
            'CALSCALE:GREGORIAN',
            'METHOD:PUBLISH',
            'BEGIN:VEVENT',
            'UID:reservation-' . (int) $row['number'] . '@' . (is_string($host) && $host !== '' ? $host : 'localhost'),
            'DTSTAMP:' . $now->setTimezone($utc)->format('Ymd\THis\Z'),
            'DTSTART:' . $start->format('Ymd\THis\Z'),
            'DTEND:' . $end->format('Ymd\THis\Z'),
            'SUMMARY:' . $esc('Vyzvednout rezervaci č. ' . (int) $row['number'] . ' – ' . $shop['shopName']),
            'LOCATION:' . $esc($shop['shopName'] . ', ' . $shop['address']),
            'DESCRIPTION:' . $esc(CzechFormat::pieces((int) $row['item_count']) . ', ' . CzechFormat::money((int) $row['total_czk']) . '. Platíte při vyzvednutí. Tel. ' . $shop['phone']),
            'END:VEVENT',
            'END:VCALENDAR',
        ];

        return implode("\r\n", array_map(self::fold(...), $lines)) . "\r\n";
    }

    /** Lines longer than 75 octets are folded (continuation starts with a space). */
    private static function fold(string $line): string
    {
        $out = '';
        $limit = 75;
        while (strlen($line) > $limit) {
            $cut = $limit;
            while ($cut > 0 && (ord($line[$cut]) & 0xC0) === 0x80) {
                $cut--; // never split a UTF-8 sequence
            }
            $out .= substr($line, 0, $cut) . "\r\n ";
            $line = substr($line, $cut);
            $limit = 74; // the leading space counts
        }

        return $out . $line;
    }

    /** "Pekárna Na Rohu" → "Pekarna Na Rohu": PRODID text without diacritics or the separators. */
    private static function ascii(string $s): string
    {
        $plain = (string) preg_replace('/\p{Mn}+/u', '', (string) \Normalizer::normalize($s, \Normalizer::FORM_D));
        $plain = trim((string) preg_replace('/[^A-Za-z0-9 .&-]+/', '', $plain));

        return $plain !== '' ? $plain : 'Rezervace';
    }
}
