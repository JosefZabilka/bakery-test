<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Mail\EmailMessage;
use Bakery\Support\Database;

final class MailWorkerTest extends DatabaseTestCase
{
    public function testRetriesWithBackoffAndGivesUpAfterFiveAttempts(): void
    {
        $id = $this->services->outbox()->enqueue(new EmailMessage('test', 'a@test.cz', null, 'Předmět', '<p>x</p>', 'x'));
        $this->mailer->failuresLeft = 99;

        $delays = ['+1 minute', '+5 minutes', '+15 minutes', '+60 minutes'];
        self::assertSame(['sent' => 0, 'failed' => 1], $this->services->mailWorker()->runOnce());
        foreach ($delays as $delay) {
            self::assertSame(['sent' => 0, 'failed' => 0], $this->services->mailWorker()->runOnce(), 'not due yet');
            $this->clock->advance($delay);
            self::assertSame(['sent' => 0, 'failed' => 1], $this->services->mailWorker()->runOnce());
        }

        $row = Database::run($this->pdo, "SELECT status, attempts, last_error FROM email_outbox WHERE id = {$id}")->fetch();
        self::assertSame('failed', $row['status']);
        self::assertSame(5, $row['attempts']);
        self::assertSame('SMTP connect() failed', $row['last_error']);
        self::assertSame(5, $this->countRows("SELECT COUNT(*) FROM email_log WHERE outbox_id = {$id} AND result = 'error'"));
    }

    public function testRecoversAfterATransientError(): void
    {
        $this->services->outbox()->enqueue(new EmailMessage('test', 'a@test.cz', 'A', 'Předmět', '<p>x</p>', 'x'));
        $this->mailer->failuresLeft = 1;

        $this->services->mailWorker()->runOnce();
        $this->clock->advance('+1 minute');
        self::assertSame(['sent' => 1, 'failed' => 0], $this->services->mailWorker()->runOnce());
        self::assertSame(1, $this->countRows("SELECT COUNT(*) FROM email_outbox WHERE status = 'sent' AND attempts = 2"));
    }

    public function testStaleSendingRowsAreRetried(): void
    {
        $id = $this->services->outbox()->enqueue(new EmailMessage('test', 'a@test.cz', null, 'S', 'h', 't'));
        $this->pdo->exec("UPDATE email_outbox SET status = 'sending' WHERE id = {$id}");

        self::assertSame(0, $this->services->mailWorker()->runOnce()['sent']);
        $this->clock->advance('+11 minutes');
        self::assertSame(1, $this->services->mailWorker()->runOnce()['sent']);
    }
}
