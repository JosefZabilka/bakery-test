<?php

declare(strict_types=1);

namespace Bakery\Export;

use Bakery\Stats\StatsFilter;
use Bakery\Stats\StatsService;
use OpenSpout\Common\Entity\Row;
use OpenSpout\Writer\XLSX\Writer;

/**
 * S07–S10: orders export. XLSX = one sheet per part (OpenSpout streams rows, constant
 * memory); CSV = one file, or a ZIP of CSVs when several parts are chosen. No customer
 * e-mail or phone (data minimisation): the customer is the name on the order, or
 * "Anonymizovaný zákazník #id".
 */
final class OrdersExportWriter
{
    public const PARTS = ['orders', 'items', 'daily'];
    private const TITLES = ['orders' => 'Objednávky', 'items' => 'Položky objednávek', 'daily' => 'Souhrn po dnech'];
    private const FILES = ['orders' => 'objednavky.csv', 'items' => 'polozky-objednavek.csv', 'daily' => 'souhrn-po-dnech.csv'];
    private const STATUS = ['new' => 'Nová', 'confirmed' => 'Potvrzená', 'in_production' => 'Ve výrobě', 'ready' => 'Připravená', 'picked_up' => 'Vydaná', 'cancelled' => 'Zrušená'];
    private const FULFILMENT = ['pickup' => 'Vyzvednutí', 'delivery' => 'Doručení'];
    private const CHANNEL = ['web' => 'Web', 'phone' => 'Telefon', 'store' => 'Prodejna'];
    private const SOURCE = ['customer' => 'Zákazník na webu', 'staff' => 'Prodejna', 'no_show' => 'Nevyzvednuto'];

    public function __construct(private readonly StatsService $stats) {}

    /**
     * @param list<string> $parts
     * @param callable(int): void $progress
     */
    public function write(StatsFilter $filter, string $format, array $parts, string $path, callable $progress): void
    {
        if ($format === 'xlsx') {
            $writer = new Writer();
            $writer->openToFile($path);
            foreach ($parts as $i => $part) {
                $sheet = $i === 0 ? $writer->getCurrentSheet() : $writer->addNewSheetAndMakeItCurrent();
                $sheet->setName(self::TITLES[$part]);
                foreach ($this->rows($filter, $part) as $row) {
                    $writer->addRow(Row::fromValues(Cells::row($row)));
                }
                $progress(10 + (int) (80 * ($i + 1) / count($parts)));
            }
            $writer->close();

            return;
        }
        if (count($parts) === 1) {
            Cells::writeCsv($path, $this->rows($filter, $parts[0]));
            $progress(90);

            return;
        }
        $zip = new \ZipArchive();
        if ($zip->open($path, \ZipArchive::CREATE | \ZipArchive::OVERWRITE) !== true) {
            throw new \RuntimeException('Cannot create ZIP');
        }
        $tmp = [];
        try {
            foreach ($parts as $i => $part) {
                $tmp[] = $file = (string) tempnam(sys_get_temp_dir(), 'stats');
                Cells::writeCsv($file, $this->rows($filter, $part));
                $zip->addFile($file, self::FILES[$part]);
                $progress(10 + (int) (80 * ($i + 1) / count($parts)));
            }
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

    /** @return \Generator<int, list<mixed>> header first */
    private function rows(StatsFilter $filter, string $part): \Generator
    {
        $amountLabel = $filter->categoryId === null ? 'Částka (Kč)' : 'Částka za kategorii (Kč)';
        $piecesLabel = $filter->categoryId === null ? 'Kusů' : 'Kusů z kategorie';
        switch ($part) {
            case 'orders':
                yield ['Číslo', 'Na den', 'Okno', 'Způsob', 'Kanál', 'Zákazník', $piecesLabel, $amountLabel, 'Stav', 'Zrušil', 'Vytvořeno'];
                foreach ($this->stats->orderRows($filter) as $r) {
                    yield [
                        (int) $r['number'],
                        (string) $r['pickup_date'],
                        substr((string) $r['window_start'], 0, 5) . '–' . substr((string) $r['window_end'], 0, 5),
                        self::FULFILMENT[(string) $r['fulfilment']] ?? (string) $r['fulfilment'],
                        self::CHANNEL[(string) $r['channel']] ?? (string) $r['channel'],
                        (string) $r['customer_name'],
                        (int) $r['pieces'],
                        (int) $r['amount'],
                        self::STATUS[(string) $r['status']] ?? (string) $r['status'],
                        $r['status'] === 'cancelled' ? (self::SOURCE[(string) $r['cancel_source']] ?? 'Prodejna') : '',
                        (new \DateTimeImmutable((string) $r['created_at'], new \DateTimeZone('UTC')))->setTimezone(new \DateTimeZone('Europe/Prague'))->format('Y-m-d H:i'),
                    ];
                }
                break;
            case 'items':
                yield ['Číslo objednávky', 'Na den', 'Produkt', 'Kategorie', 'Cena za kus (Kč)', 'Kusů', 'Celkem (Kč)', 'Stav objednávky'];
                foreach ($this->stats->itemRows($filter) as $r) {
                    yield [
                        (int) $r['number'],
                        (string) $r['pickup_date'],
                        (string) $r['product_name_snapshot'],
                        (string) $r['category'],
                        (int) $r['unit_price_snapshot'],
                        (int) $r['qty'],
                        (int) $r['unit_price_snapshot'] * (int) $r['qty'],
                        self::STATUS[(string) $r['status']] ?? (string) $r['status'],
                    ];
                }
                break;
            default:
                yield ['Den', 'Objednávky', 'Tržba (Kč)', 'Kusů', 'Zrušené', 'Ušlá tržba (Kč)'];
                foreach ($this->stats->dailyRows($filter) as $r) {
                    yield [$r['date'], $r['orders'], $r['revenue'], $r['pieces'], $r['cancelled'], $r['lost']];
                }
        }
    }
}
