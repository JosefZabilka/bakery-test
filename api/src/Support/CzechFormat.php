<?php

declare(strict_types=1);

namespace Bakery\Support;

/** Czech display formats for e-mails and .ics (the front ends format with Intl themselves). */
final class CzechFormat
{
    private const NBSP = "\u{00A0}";
    private const WEEKDAYS = [1 => 'po', 2 => 'út', 3 => 'st', 4 => 'čt', 5 => 'pá', 6 => 'so', 7 => 'ne'];

    private const ON_WEEKDAYS = [1 => 'v pondělí', 2 => 'v úterý', 3 => 've středu', 4 => 've čtvrtek', 5 => 'v pátek', 6 => 'v sobotu', 7 => 'v neděli'];

    /** "v sobotu", "ve středu" (e-mail subjects: «přijede v sobotu»). */
    public static function onWeekday(\DateTimeImmutable $date): string
    {
        return str_replace(' ', self::NBSP, self::ON_WEEKDAYS[(int) $date->format('N')]);
    }

    /** "do 1 hodiny", "do 2 hodin": the genitive after «do». */
    public static function hours(int $count): string
    {
        return $count . self::NBSP . ($count === 1 ? 'hodiny' : 'hodin');
    }

    /** 1 500 Kč (NBSP thousands separator and before Kč). */
    public static function money(int $czk): string
    {
        return number_format($czk, 0, ',', self::NBSP) . self::NBSP . 'Kč';
    }

    /** "so 28. 11." */
    public static function day(\DateTimeImmutable $date): string
    {
        return self::WEEKDAYS[(int) $date->format('N')] . ' ' . $date->format('j') . '.' . self::NBSP . $date->format('n') . '.';
    }

    /** "pá 27. 11. 18:00" in Europe/Prague. */
    public static function dayTime(\DateTimeImmutable $moment): string
    {
        $local = $moment->setTimezone(new \DateTimeZone('Europe/Prague'));

        return self::day($local) . ' ' . $local->format('G:i');
    }

    /** "7:00–9:00" from HH:MM[:SS] times. */
    public static function window(string $start, string $end): string
    {
        return self::time($start) . '–' . self::time($end);
    }

    public static function time(string $hhmm): string
    {
        [$h, $m] = explode(':', $hhmm);

        return (int) $h . ':' . $m;
    }

    /** 1 kus, 2 kusy, 5 kusů. */
    public static function pieces(int $count): string
    {
        $word = match (true) {
            $count === 1 => 'kus',
            $count >= 2 && $count <= 4 => 'kusy',
            default => 'kusů',
        };

        return $count . self::NBSP . $word;
    }
}
