<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

/**
 * Parallel submits from separate PHP processes (own DB connections) released at the same
 * moment: the row locks must keep stock and window capacity from overselling.
 */
final class ConcurrencyTest extends ShopTestCase
{
    public function testParallelSubmitsNeverOversellTheDailyLimit(): void
    {
        $this->pdo->exec('UPDATE pickup_windows SET capacity = 100');
        $results = $this->parallel(12, fn(int $i): array => $this->body([
            'items' => [['productId' => $this->bread, 'qty' => 1], ['productId' => $this->roll, 'qty' => 1]],
            'customer' => ['name' => "Zákazník {$i}", 'email' => "z{$i}@example.cz"],
        ]));

        $statuses = array_count_values(array_column($results, 'status'));
        self::assertSame(5, $statuses[201] ?? 0, 'bread limit is 5: ' . print_r($statuses, true));
        self::assertSame(7, $statuses[409] ?? 0);
        foreach ($results as $r) {
            if ($r['status'] === 409) {
                self::assertSame('stock_changed', $r['body']['error']['code']);
                self::assertSame([['productId' => $this->roll, 'qty' => 1]], $r['body']['error']['cart']['items']);
            }
        }
        self::assertSame(5, $this->countRows("SELECT SUM(ri.qty) FROM reservation_items ri JOIN reservations r ON r.id = ri.reservation_id
            WHERE ri.product_id = {$this->bread} AND r.status <> 'cancelled'"));
        self::assertSame(0, $this->remaining($this->bread));
        self::assertSame(5, $this->countRows("SELECT COUNT(*) FROM email_outbox WHERE template = 'E02'"));
        self::assertSame(5, $this->countRows('SELECT COUNT(DISTINCT number) FROM reservations'));
    }

    public function testParallelSubmitsNeverOverfillAWindow(): void
    {
        $results = $this->parallel(10, fn(int $i): array => $this->body([
            'items' => [['productId' => $this->roll, 'qty' => 2]],
            'customer' => ['name' => "Zákazník {$i}", 'email' => "w{$i}@example.cz"],
        ]));

        $statuses = array_count_values(array_column($results, 'status'));
        self::assertSame(3, $statuses[201] ?? 0, 'window 7–9 holds 3: ' . print_r($statuses, true));
        self::assertSame(7, $statuses[409] ?? 0);
        self::assertSame(['window_full'], array_values(array_unique(array_map(
            static fn(array $r): string => $r['body']['error']['code'],
            array_filter($results, static fn(array $r): bool => $r['status'] === 409),
        ))));
        self::assertSame(3, $this->countRows('SELECT COUNT(*) FROM reservations WHERE window_id = ' . $this->windowId(self::SAT)));
    }

    public function testParallelDoubleSubmitWithOneKeyCreatesOneReservation(): void
    {
        $body = $this->body();
        $results = $this->parallel(6, static fn(): array => $body, 'double-submit-key-1');

        self::assertSame([201], array_values(array_unique(array_column($results, 'status'))), print_r($results, true));
        self::assertCount(1, array_unique(array_map(static fn(array $r): int => $r['body']['reservation']['number'], $results)));
        self::assertSame(1, $this->countRows('SELECT COUNT(*) FROM reservations'));
        self::assertSame(1, $this->countRows('SELECT COUNT(*) FROM email_outbox'));
    }

    /**
     * @param callable(int): array<string, mixed> $body
     * @return list<array{status: int, body: array<string, mixed>}>
     */
    private function parallel(int $n, callable $body, string $key = ''): array
    {
        $script = dirname(__DIR__) . '/Support/parallel-submit.php';
        $start = sprintf('%.6F', microtime(true) + 1.5);
        $now = $this->clock->nowDb();
        $procs = [];
        for ($i = 0; $i < $n; $i++) {
            $cmd = [PHP_BINARY, $script, $start, $now, (string) json_encode($body($i)), $key];
            $proc = proc_open($cmd, [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes);
            self::assertIsResource($proc);
            $procs[] = [$proc, $pipes];
        }
        $results = [];
        foreach ($procs as [$proc, $pipes]) {
            $out = (string) stream_get_contents($pipes[1]);
            $err = (string) stream_get_contents($pipes[2]);
            fclose($pipes[1]);
            fclose($pipes[2]);
            proc_close($proc);
            $decoded = json_decode($out, true);
            self::assertIsArray($decoded, "child failed: {$out} {$err}");
            self::assertIsInt($decoded['status'] ?? null);
            self::assertIsArray($decoded['body'] ?? null);
            $results[] = ['status' => $decoded['status'], 'body' => $decoded['body']];
        }

        return $results;
    }
}
