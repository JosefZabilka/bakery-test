<?php

declare(strict_types=1);

namespace Bakery\Export;

/** Spreadsheet cell helpers shared by the XLSX and CSV writers. */
final class Cells
{
    /**
     * A text cell starting with = + - @ (or tab / CR) would run as a formula in Excel or
     * LibreOffice: prefix it with ' (formula injection). Numbers stay numbers.
     */
    public static function safe(mixed $value): mixed
    {
        if (is_string($value) && $value !== '' && in_array($value[0], ['=', '+', '-', '@', "\t", "\r"], true)) {
            return "'" . $value;
        }

        return $value;
    }

    /**
     * @param list<mixed> $row
     * @return list<mixed>
     */
    public static function row(array $row): array
    {
        return array_map(self::safe(...), $row);
    }

    /**
     * CSV for Czech Excel: UTF-8 with BOM, ";" separator, CRLF rows.
     *
     * @param iterable<list<mixed>> $rows header first
     */
    public static function writeCsv(string $path, iterable $rows): void
    {
        $out = fopen($path, 'wb');
        if ($out === false) {
            throw new \RuntimeException('Cannot write CSV');
        }
        fwrite($out, "\u{FEFF}");
        foreach ($rows as $row) {
            fputcsv($out, array_map(static fn(mixed $v): string => $v === null ? '' : (string) $v, self::row($row)), ';', '"', '', "\r\n");
        }
        fclose($out);
    }
}
