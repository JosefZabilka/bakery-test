<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Support\Database;
use OpenSpout\Reader\XLSX\Reader;

/** Statistiky objednávek (S01–S11): numbers, periods, filters, series, export. */
final class StatsTest extends AdminPhase4TestCase
{
    private const WEEK = 'from=2026-11-16&to=2026-11-22';
    private int $customer;

    protected function setUp(): void
    {
        parent::setUp();
        foreach (glob(sys_get_temp_dir() . '/bakery-test-exports/*') ?: [] as $file) {
            unlink($file);
        }
        $this->customer = $this->customerRow('Jana Nováková', 'jana@example.cz', '+420601234567');
        // Week Mon 16 – Sun 22 Nov 2026 (prices incl. VAT: bread 89, roll 5, vánočka 129).
        $this->order($this->customer, '2026-11-16', [[$this->bread, 2]], 'confirmed', ['created_at' => '2026-11-10 08:00:00']);   // 178, made last week
        $this->order($this->customer, '2026-11-17', [[$this->roll, 10], [$this->bread, 1]], 'picked_up');                           // 139
        $this->order($this->customer, '2026-11-18', [[$this->vanocka, 1]], 'cancelled', ['cancel_source' => 'customer']);         // lost 129
        $this->order($this->customer, '2026-11-20', [[$this->vanocka, 12], [$this->roll, 10]], 'confirmed', ['window_start' => '09:00:00', 'window_end' => '11:00:00']); // 1598, 22 ks = large
        $this->order($this->customer, '2026-11-22', [[$this->bread, 1]], 'cancelled');                                            // lost 89 (staff)
        $this->order($this->customer, '2026-11-19', [[$this->roll, 4]], 'new', ['fulfilment' => 'delivery']);                    // 20, delivery
        $this->order($this->customer, '2026-11-23', [[$this->bread, 5]]);                                                         // next week
        $this->order($this->customer, '2026-11-10', [[$this->bread, 1]]);                                                         // previous week: 89
        Database::run($this->pdo, "INSERT INTO closed_days (date, note) VALUES ('2026-11-21', 'Inventura')");
    }

    public function testSummaryNumbersAndPreviousPeriod(): void
    {
        $this->loginOwner();
        $s = $this->getJson('/api/v1/admin/stats/summary?' . self::WEEK);
        self::assertSame(['from' => '2026-11-09', 'to' => '2026-11-15'], $s['previousRange']);
        self::assertSame(['value' => 4, 'previous' => 1, 'deltaPct' => 300], $s['kpis']['orders']);
        self::assertSame(['value' => 1935, 'previous' => 89, 'deltaPct' => 2074.2], $s['kpis']['revenueCzk']);
        self::assertSame(484, $s['kpis']['averageCzk']['value']);
        self::assertSame(39, $s['kpis']['pieces']['value']);
        self::assertSame(['value' => 2, 'previous' => 0, 'deltaPct' => null, 'ratePct' => 33.3], $s['kpis']['cancelled']);
        self::assertSame(1, $s['kpis']['largeOrders']['value']);
        self::assertSame(['count' => 2, 'ratePct' => 33.3, 'lostRevenueCzk' => 218, 'byReason' => ['customer' => 1, 'staff' => 1, 'no_show' => 0]], $s['cancellations']);
        self::assertSame(['orders' => 3, 'sharePct' => 75, 'revenueCzk' => 1915, 'averageCzk' => 638], $s['fulfilment']['pickup']);
        self::assertSame(['orders' => 1, 'sharePct' => 25, 'revenueCzk' => 20, 'averageCzk' => 20], $s['fulfilment']['delivery']);
        self::assertSame(['minQty' => 20, 'minTotalCzk' => 1500], $s['largeOrderThreshold']);
        self::assertFalse($s['empty']);
        self::assertFalse($s['deliveryEnabled']);
        self::assertSame(['chleb', 'pecivo', 'vanocka'], array_column($s['categories'], 'slug'));
    }

    public function testCategoryAndFulfilmentFilters(): void
    {
        $this->loginOwner();
        $s = $this->getJson('/api/v1/admin/stats/summary?' . self::WEEK . '&category=pecivo');
        // Only roll lines count: 50 + 50 + 20; orders = those with a roll line.
        self::assertSame(3, $s['kpis']['orders']['value']);
        self::assertSame(120, $s['kpis']['revenueCzk']['value']);
        self::assertSame(24, $s['kpis']['pieces']['value']);
        self::assertSame(0, $s['kpis']['cancelled']['value']);
        self::assertSame(1, $s['kpis']['largeOrders']['value'], 'large is a whole-order property');
        self::assertSame('pecivo', $s['filters']['category']);
        self::assertSame(120, $this->getJson('/api/v1/admin/stats/summary?' . self::WEEK . '&category=2')['kpis']['revenueCzk']['value'], 'id works too');

        $pickup = $this->getJson('/api/v1/admin/stats/summary?' . self::WEEK . '&fulfilment=pickup');
        self::assertSame([3, 1915], [$pickup['kpis']['orders']['value'], $pickup['kpis']['revenueCzk']['value']]);
        $none = $this->getJson('/api/v1/admin/stats/summary?from=2026-12-01&to=2026-12-07');
        self::assertTrue($none['empty']);
        self::assertSame(0, $none['kpis']['averageCzk']['value']);

        foreach (['from=2026-11-22&to=2026-11-16', 'from=2023-01-01&to=2026-11-22', 'from=2026-02-30&to=2026-03-01', 'to=2026-03-01', self::WEEK . '&category=dorty', self::WEEK . '&fulfilment=drone'] as $bad) {
            $this->send('GET', '/api/v1/admin/stats/summary?' . $bad, null, 422);
        }
    }

    public function testDailySeriesMarksClosedDays(): void
    {
        $this->loginOwner();
        $s = $this->getJson('/api/v1/admin/stats/series?' . self::WEEK . '&metric=orders');
        self::assertSame('day', $s['granularity']);
        self::assertCount(7, $s['points']);
        $byDay = array_column($s['points'], null, 'start');
        self::assertSame(['start' => '2026-11-16', 'end' => '2026-11-16', 'revenueCzk' => 178, 'orders' => 1, 'closed' => false], $byDay['2026-11-16']);
        self::assertTrue($byDay['2026-11-21']['closed']);
        self::assertFalse($byDay['2026-11-22']['closed'], 'open day with only a cancelled order');
        self::assertSame(0, $byDay['2026-11-22']['orders']);
        self::assertSame(1935, array_sum(array_column($s['points'], 'revenueCzk')));
        $this->send('GET', '/api/v1/admin/stats/series?' . self::WEEK . '&metric=profit', null, 422);
    }

    public function testLongRangesAggregateByWeekThenMonth(): void
    {
        $this->loginOwner();
        // 76 days across the end of summer time (25 Oct): weeks start on Monday, the first is cut to the range.
        $weeks = $this->getJson('/api/v1/admin/stats/series?from=2026-10-01&to=2026-12-15')['points'];
        self::assertSame('week', $this->getJson('/api/v1/admin/stats/series?from=2026-10-01&to=2026-12-15')['granularity']);
        self::assertCount(12, $weeks);
        self::assertSame(['2026-10-01', '2026-10-04'], [$weeks[0]['start'], $weeks[0]['end']]);
        self::assertSame(['2026-10-19', '2026-10-25'], [$weeks[3]['start'], $weeks[3]['end']]);
        self::assertSame(['2026-10-26', '2026-11-01'], [$weeks[4]['start'], $weeks[4]['end']]);
        $w = array_column($weeks, null, 'start');
        self::assertSame([1935, 4], [$w['2026-11-16']['revenueCzk'], $w['2026-11-16']['orders']]);
        self::assertSame(89, $w['2026-11-09']['revenueCzk']);
        self::assertSame(['2026-12-14', '2026-12-15'], [$weeks[11]['start'], $weeks[11]['end']]);

        $months = $this->getJson('/api/v1/admin/stats/series?from=2025-11-01&to=2026-12-31');
        self::assertSame('month', $months['granularity']);
        self::assertCount(14, $months['points']);
        $m = array_column($months['points'], null, 'start');
        self::assertSame(['end' => '2026-11-30', 'revenueCzk' => 1935 + 89 + 445, 'orders' => 6], ['end' => $m['2026-11-01']['end'], 'revenueCzk' => $m['2026-11-01']['revenueCzk'], 'orders' => $m['2026-11-01']['orders']]);
    }

    public function testTopProductsHeatmapAndLargeOrders(): void
    {
        $this->loginOwner();
        $top = $this->getJson('/api/v1/admin/stats/top-products?' . self::WEEK);
        self::assertSame([['Vánočka', 12, 1548, 80], ['Kváskový chléb', 3, 267, 13.8], ['Rohlík', 24, 120, 6.2]], array_map(static fn(array $p): array => [$p['name'], $p['qty'], $p['revenueCzk'], $p['sharePct']], $top['products']));
        self::assertSame('Vánočka', $top['products'][0]['category']);
        $byQty = $this->getJson('/api/v1/admin/stats/top-products?' . self::WEEK . '&by=qty&limit=2');
        self::assertSame(['Rohlík', 'Vánočka'], array_column($byQty['products'], 'name'));
        self::assertSame(61.5, $byQty['products'][0]['sharePct']);
        self::assertSame(['Rohlík'], array_column($this->getJson('/api/v1/admin/stats/top-products?' . self::WEEK . '&category=pecivo')['products'], 'name'));

        $heat = $this->getJson('/api/v1/admin/stats/heatmap?' . self::WEEK);
        self::assertSame(["07:00\u{2013}09:00", "09:00\u{2013}11:00"], $heat['windows']);
        self::assertCount(7, $heat['rows']);
        $rows = array_column($heat['rows'], 'cells', 'weekday');
        self::assertSame([1, 0], array_column($rows[1], 'orders'), 'Monday 7–9');
        self::assertSame([0, 1], array_column($rows[5], 'orders'), 'Friday 9–11');
        self::assertSame([0, 0], array_column($rows[7], 'orders'), 'cancelled orders do not count');
        self::assertSame(1, $heat['max']);

        $large = $this->getJson('/api/v1/admin/stats/large-orders?' . self::WEEK);
        self::assertSame(1, $large['total']);
        self::assertSame(['customerName' => 'Jana Nováková', 'pickupDate' => '2026-11-20', 'pieces' => 22, 'totalCzk' => 1598, 'status' => 'confirmed'], array_intersect_key($large['orders'][0], array_flip(['customerName', 'pickupDate', 'pieces', 'totalCzk', 'status'])));
        self::assertArrayNotHasKey('email', $large['orders'][0]);
        $this->send('PUT', '/api/v1/admin/settings/large-orders', ['minQty' => 2, 'minTotalCzk' => 1500], 200);
        self::assertSame(4, $this->getJson('/api/v1/admin/stats/large-orders?' . self::WEEK)['total']);
        self::assertSame(4, $this->getJson('/api/v1/admin/stats/summary?' . self::WEEK)['kpis']['largeOrders']['value']);
    }

    public function testPermissions(): void
    {
        $this->loginAs('prodavac');
        foreach (['summary', 'series', 'top-products', 'heatmap', 'large-orders'] as $part) {
            self::assertSame(403, $this->request('GET', "/api/v1/admin/stats/{$part}?" . self::WEEK)->getStatusCode(), $part);
        }
        self::assertSame(403, $this->request('POST', '/api/v1/admin/stats/export', ['from' => '2026-11-16', 'to' => '2026-11-22', 'format' => 'csv', 'parts' => ['orders']])->getStatusCode());
        $this->loginAs('pekar');
        self::assertSame(403, $this->request('GET', '/api/v1/admin/stats/summary?' . self::WEEK)->getStatusCode());
        $this->loginAs('vedouci');
        self::assertSame(200, $this->request('GET', '/api/v1/admin/stats/summary?' . self::WEEK)->getStatusCode());
        self::assertSame(202, $this->request('POST', '/api/v1/admin/stats/export', ['from' => '2026-11-16', 'to' => '2026-11-22', 'format' => 'csv', 'parts' => ['orders']])->getStatusCode());
    }

    public function testCsvExportWithoutContactDataAndFormulaSafe(): void
    {
        $evil = $this->customerRow('=HYPERLINK("http://x","klik")', 'evil@example.cz', '+420700000001');
        $this->order($evil, '2026-11-17', [[$this->bread, 1]]);
        $this->loginOwner();
        $job = $this->send('POST', '/api/v1/admin/stats/export', ['from' => '2026-11-16', 'to' => '2026-11-22', 'format' => 'csv', 'parts' => ['orders']], 202)['job'];
        self::assertSame(['csv', 'objednavky-2026-11-16-az-2026-11-22.csv'], [$job['format'], $job['fileName']]);
        $this->services->exportWorker()->runOnce();
        $response = $this->request('GET', '/api/v1/admin/exports/' . $job['id'] . '/download');
        self::assertSame('text/csv; charset=utf-8', $response->getHeaderLine('Content-Type'));
        $csv = (string) $response->getBody();
        self::assertStringStartsWith("\u{FEFF}Číslo;\"Na den\";Okno;Způsob;Kanál;Zákazník;Kusů;\"Částka (Kč)\";Stav;Zrušil;Vytvořeno\r\n", $csv);
        $lines = array_values(array_filter(explode("\r\n", $csv)));
        self::assertCount(1 + 7, $lines, 'header + 7 orders incl. the cancelled ones');
        self::assertStringContainsString(';129;Zrušená;"Zákazník na webu";', $csv);
        self::assertStringContainsString(';89;Zrušená;Prodejna;', $csv);
        self::assertStringContainsString(';"\'=HYPERLINK(""http://x"",""klik"")";', $csv);
        foreach (['jana@example.cz', 'evil@example.cz', '601234567', '700000001'] as $contact) {
            self::assertStringNotContainsString($contact, $csv);
        }
        self::assertSame(409, $this->request('POST', '/api/v1/admin/stats/export', ['from' => '2026-12-01', 'to' => '2026-12-07', 'format' => 'csv', 'parts' => ['orders']])->getStatusCode());
        $fields = $this->send('POST', '/api/v1/admin/stats/export', ['from' => '2026-11-16', 'to' => '2026-11-22', 'format' => 'pdf', 'parts' => ['secret']], 422)['error']['fields'];
        self::assertSame(['format', 'parts'], array_keys($fields));
    }

    public function testCsvWithSeveralPartsIsAZip(): void
    {
        $this->loginOwner();
        $job = $this->send('POST', '/api/v1/admin/stats/export', ['from' => '2026-11-16', 'to' => '2026-11-22', 'format' => 'csv', 'parts' => ['daily', 'orders'], 'category' => 'pecivo'], 202)['job'];
        self::assertSame(['zip', 'objednavky-2026-11-16-az-2026-11-22.zip'], [$job['format'], $job['fileName']]);
        $this->services->exportWorker()->runOnce();
        $path = tempnam(sys_get_temp_dir(), 'zip');
        file_put_contents($path, (string) $this->request('GET', '/api/v1/admin/exports/' . $job['id'] . '/download')->getBody());
        $zip = new \ZipArchive();
        self::assertTrue($zip->open($path));
        self::assertSame(['objednavky.csv', 'souhrn-po-dnech.csv'], [$zip->getNameIndex(0), $zip->getNameIndex(1)]);
        $daily = array_values(array_filter(explode("\r\n", (string) $zip->getFromName('souhrn-po-dnech.csv'))));
        self::assertCount(8, $daily);
        self::assertSame('2026-11-17;1;50;10;0;0', $daily[2], 'category filter: only roll lines');
        self::assertStringContainsString('Částka za kategorii (Kč)', (string) $zip->getFromName('objednavky.csv'));
        $zip->close();
        unlink($path);
    }

    public function testXlsxHasOneSheetPerPart(): void
    {
        $this->loginOwner();
        $job = $this->send('POST', '/api/v1/admin/stats/export', ['from' => '2026-11-16', 'to' => '2026-11-22', 'format' => 'xlsx', 'parts' => ['items', 'orders', 'daily']], 202)['job'];
        $this->services->exportWorker()->runOnce();
        $done = $this->getJson('/api/v1/admin/exports/' . $job['id'])['job'];
        self::assertSame('done', $done['status']);
        $path = tempnam(sys_get_temp_dir(), 'xlsx') . '.xlsx';
        file_put_contents($path, (string) $this->request('GET', '/api/v1/admin/exports/' . $job['id'] . '/download')->getBody());
        $reader = new Reader();
        $reader->open($path);
        $sheets = [];
        foreach ($reader->getSheetIterator() as $sheet) {
            $rows = [];
            foreach ($sheet->getRowIterator() as $row) {
                $rows[] = $row->toArray();
            }
            $sheets[$sheet->getName()] = $rows;
        }
        $reader->close();
        unlink($path);
        self::assertSame(['Objednávky', 'Položky objednávek', 'Souhrn po dnech'], array_keys($sheets), 'canonical order');
        self::assertCount(1 + 6, $sheets['Objednávky']);
        self::assertSame(1598, $sheets['Objednávky'][5][7], 'numbers stay numbers');
        self::assertCount(1 + 8, $sheets['Položky objednávek']);
        self::assertSame(['Den', 'Objednávky', 'Tržba (Kč)', 'Kusů', 'Zrušené', 'Ušlá tržba (Kč)'], $sheets['Souhrn po dnech'][0]);
        self::assertSame(1935, array_sum(array_column(array_slice($sheets['Souhrn po dnech'], 1), 2)));
        self::assertStringNotContainsString('jana@example.cz', json_encode($sheets, JSON_UNESCAPED_UNICODE) ?: '');
    }
}
