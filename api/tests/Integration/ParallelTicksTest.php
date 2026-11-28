<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

/**
 * The same offline queue sent by several requests at the same moment (a tablet retrying while
 * the first request is still running, or two tabs): every event is applied exactly once.
 */
final class ParallelTicksTest extends Phase5TestCase
{
    public function testSameQueueSentInParallelIsAppliedOnce(): void
    {
        $order = $this->todayOrder([[$this->roll, 30], [$this->vanocka, 2]]);
        $rolls = $this->itemId($order, $this->roll);
        $vanocky = $this->itemId($order, $this->vanocka);
        $this->signInDevice();
        $queue = ['events' => [
            $this->ev($rolls, 'baked', 1, 'par-tablet-0001'),
            $this->ev($rolls, 'packed', 1, 'par-tablet-0002'),
            $this->ev($vanocky, 'packed', 1, 'par-tablet-0003'),
            $this->ev($vanocky, 'undo', 1, 'par-tablet-0004'),
            $this->ev($vanocky, 'packed', 1, 'par-tablet-0005'),
        ]];

        $runs = $this->parallel(6, $queue);
        foreach ($runs as $run) {
            self::assertSame(200, $run['status'], (string) json_encode($run['body']));
            self::assertSame(['ok', 'ok', 'ok', 'ok', 'ok'], array_column($run['body']['results'], 'result'));
        }
        // Each event was new for exactly one request; the others got its stored outcome.
        for ($i = 0; $i < 5; $i++) {
            $fresh = array_filter($runs, static fn(array $run): bool => $run['body']['results'][$i]['replayed'] === false);
            self::assertCount(1, $fresh, "event {$i} applied once");
        }
        self::assertSame(5, $this->countRows('SELECT COUNT(*) FROM item_progress_events'));
        self::assertSame(1, $this->countRows('SELECT COUNT(*) FROM item_progress_events WHERE reverted_at IS NOT NULL'));
        self::assertSame(['packed', 'packed'], array_column($this->itemRows($order), 'progress_status'));
        self::assertSame('ready', $this->orderStatus($order));
        self::assertSame(['production_start', 'ready_auto', 'ready_reopen', 'ready_auto'], array_column(
            \Bakery\Support\Database::all($this->pdo, 'SELECT action FROM reservation_status_history WHERE reservation_id = ? ORDER BY id', [$order]),
            'action',
        ));
        self::assertSame(['cancelled', 'pending'], array_column($this->outbox('E04'), 'status'));
    }

    /**
     * @param array<string, mixed> $body
     * @return list<array{status: int, body: array<string, mixed>}>
     */
    private function parallel(int $n, array $body): array
    {
        $script = dirname(__DIR__) . '/Support/parallel-ticks.php';
        $start = sprintf('%.6F', microtime(true) + 1.5);
        $procs = [];
        for ($i = 0; $i < $n; $i++) {
            $cmd = [PHP_BINARY, $script, $start, $this->clock->nowDb(), (string) json_encode($this->deviceJar), (string) json_encode($body)];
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
