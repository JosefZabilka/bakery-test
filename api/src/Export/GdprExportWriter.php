<?php

declare(strict_types=1);

namespace Bakery\Export;

use Bakery\Customers\CustomerGdpr;

/** K12–K14: ZIP with data.json (everything) and one CSV per part, plus a short README. */
final class GdprExportWriter
{
    private const PARTS = [
        'adresy' => 'adresy.csv',
        'objednavky' => 'objednavky.csv',
        'polozky_objednavek' => 'polozky-objednavek.csv',
        'emaily' => 'emaily.csv',
    ];

    public function __construct(private readonly CustomerGdpr $gdpr) {}

    /** @param callable(int): void $progress */
    public function write(int $customerId, string $path, callable $progress): void
    {
        $data = $this->gdpr->exportData($customerId);
        $progress(40);
        $zip = new \ZipArchive();
        if ($zip->open($path, \ZipArchive::CREATE | \ZipArchive::OVERWRITE) !== true) {
            throw new \RuntimeException('Cannot create ZIP');
        }
        $tmp = [];
        try {
            $zip->addFromString('data.json', (string) json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR));
            $profile = $data['profil'];
            $tmp[] = $file = (string) tempnam(sys_get_temp_dir(), 'gdpr');
            Cells::writeCsv($file, [array_keys($profile), array_values($profile)]);
            $zip->addFile($file, 'profil.csv');
            foreach (self::PARTS as $key => $name) {
                /** @var list<array<string, mixed>> $rows */
                $rows = $data[$key];
                $tmp[] = $file = (string) tempnam(sys_get_temp_dir(), 'gdpr');
                $header = $rows === [] ? ['(žádné záznamy)'] : array_keys($rows[0]);
                Cells::writeCsv($file, [$header, ...array_map(static fn(array $r): array => array_values($r), $rows)]);
                $zip->addFile($file, $name);
            }
            $zip->addFromString('README.txt', "Export osobních údajů zákazníka č. {$customerId}.\r\n"
                . "data.json obsahuje všechno najednou, soubory CSV (UTF-8, oddělovač ;) totéž po částech.\r\n"
                . 'Časy jsou v pražském čase. Částky v Kč včetně DPH.' . "\r\n");
            $progress(80);
            if ($zip->close() !== true) {
                throw new \RuntimeException('Cannot write ZIP');
            }
        } finally {
            foreach ($tmp as $file) {
                if (is_file($file)) {
                    unlink($file);
                }
            }
        }
    }
}
