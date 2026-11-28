<?php

declare(strict_types=1);

namespace Bakery\Tests\Unit;

use Bakery\Services;
use Bakery\Support\AutoWorker;
use Bakery\Support\Config;
use PHPUnit\Framework\TestCase;

final class AutoWorkerTest extends TestCase
{
    private string $stamp;
    private int $passes = 0;
    private int $finished = 0;

    protected function setUp(): void
    {
        $this->stamp = sys_get_temp_dir() . '/bakery-auto-worker-' . bin2hex(random_bytes(4));
    }

    protected function tearDown(): void
    {
        @unlink($this->stamp);
    }

    private function worker(string $enabled = '1'): AutoWorker
    {
        return new AutoWorker(
            new Config(['WORKER_AUTO' => $enabled]),
            $this->stamp,
            function (): Services {
                $this->passes++;
                // The pass itself is MailWorker/ExportWorker (tested elsewhere); a failure must not escape.
                throw new \RuntimeException('no database here');
            },
            function (): void {
                $this->finished++;
            },
        );
    }

    public function testOffWithoutWorkerAuto(): void
    {
        self::assertFalse($this->worker('')->afterResponse(1_000_000));
        self::assertFalse($this->worker('0')->afterResponse(1_000_000));
        self::assertSame(0, $this->passes);
        self::assertFileDoesNotExist($this->stamp);
    }

    public function testRunsAtMostOnceAMinuteAfterTheResponse(): void
    {
        $worker = $this->worker();

        self::assertTrue($worker->afterResponse(1_000_000));
        self::assertSame(1, $this->finished, 'the visitor is let go first');
        self::assertFalse($worker->afterResponse(1_000_059));
        self::assertTrue($worker->afterResponse(1_000_060));
        self::assertSame(2, $this->passes);
        self::assertSame('1000060', file_get_contents($this->stamp));
    }

    public function testSkipsWhileAnotherPassHoldsTheLock(): void
    {
        $other = fopen($this->stamp, 'c+');
        self::assertNotFalse($other);
        flock($other, LOCK_EX);
        try {
            self::assertFalse($this->worker()->afterResponse(1_000_000));
            self::assertSame(0, $this->passes);
        } finally {
            flock($other, LOCK_UN);
            fclose($other);
        }
    }

    public function testNoStampFolderMeansNoPass(): void
    {
        $worker = new AutoWorker(new Config(['WORKER_AUTO' => '1']), '/nonexistent-dir/stamp', fn(): Services => throw new \LogicException('not called'));

        self::assertFalse(@$worker->afterResponse());
    }
}
