<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Mail\EmailMessage;

/**
 * No SMTP server: the real PHPMailer transport sends through PHP mail() (or sendmail when the
 * host disabled mail()). A child PHP process gets php.ini sendmail_path pointing at a fake
 * sendmail that stores what it receives, so nothing leaves the machine.
 */
final class LocalMailTransportTest extends ShopTestCase
{
    private string $dir;

    protected function setUp(): void
    {
        parent::setUp();
        $this->dir = sys_get_temp_dir() . '/bakery-local-mail-' . bin2hex(random_bytes(4));
        mkdir($this->dir);
        $this->pdo->exec("INSERT INTO settings (`key`, `value`) VALUES ('mail_from_email', 'objednavky@pekarnaulipy.cz'), ('mail_from_name', 'Pekárna U Lípy')");
    }

    protected function tearDown(): void
    {
        foreach ((array) glob($this->dir . '/*') as $file) {
            @unlink((string) $file);
        }
        @rmdir($this->dir);
        parent::tearDown();
    }

    public function testOrderEmailGoesOutThroughMailWithoutSmtp(): void
    {
        $this->reserve();
        self::assertCount(1, $this->outbox('E02'));

        $result = $this->worker($this->fakeSendmail(0));

        self::assertSame(['sent' => 1, 'failed' => 0], $result['json'], $result['stderr']);
        self::assertSame('sent', $this->outbox('E02')[0]['status']);
        $mail = (string) file_get_contents($this->dir . '/mail.eml');
        self::assertStringContainsString('To: =?utf-8?Q?Jana_Nov=C3=A1kov=C3=A1?= <jana@example.cz>', $mail);
        self::assertStringContainsString('From: =?utf-8?Q?Pek=C3=A1rna_U_L=C3=ADpy?= <objednavky@pekarnaulipy.cz>', $mail);
        self::assertStringContainsString('Content-Type: multipart/alternative', $mail, 'HTML + text part');
        self::assertStringContainsString('-fobjednavky@pekarnaulipy.cz', (string) file_get_contents($this->dir . '/args'), 'envelope sender on the own domain (SPF)');
    }

    public function testSendmailWhenTheHostDisabledMail(): void
    {
        $this->services->outbox()->enqueue(new EmailMessage('test', 'eva@example.cz', 'Eva', 'Předmět', '<p>Ahoj</p>', 'Ahoj'));

        $result = $this->worker($this->fakeSendmail(0), ['-d', 'disable_functions=mail']);

        self::assertSame(['sent' => 1, 'failed' => 0], $result['json'], $result['stderr']);
        self::assertStringContainsString('<eva@example.cz>', (string) file_get_contents($this->dir . '/mail.eml'));
        self::assertMatchesRegularExpression('/(^| )-t( |$)/', (string) file_get_contents($this->dir . '/args'), 'sendmail reads recipients from the headers');
    }

    public function testFailedMailIsLoggedAndRetriedNotDropped(): void
    {
        $id = $this->services->outbox()->enqueue(new EmailMessage('test', 'eva@example.cz', null, 'Předmět', '<p>x</p>', 'x'));
        $log = $this->dir . '/php-error.log';

        $result = $this->worker($this->fakeSendmail(1), ['-d', 'error_log=' . $log]);

        self::assertSame(['sent' => 0, 'failed' => 1], $result['json'], $result['stderr']);
        $row = $this->outbox()[0];
        self::assertSame($id, (int) $row['id']);
        self::assertSame('pending', $row['status'], 'retried later');
        self::assertSame(1, (int) $row['attempts']);
        self::assertStringStartsWith('Funkce mail() hostingu e-mail nepřijala:', (string) $row['last_error']);
        self::assertSame(1, $this->countRows("SELECT COUNT(*) FROM email_log WHERE result = 'error' AND message LIKE 'Funkce mail()%'"), 'Zprávy show it');
        self::assertStringContainsString('Funkce mail() hostingu e-mail nepřijala', (string) file_get_contents($log), 'PHP error log');
    }

    public function testNothingCanSendKeepsMailsQueuedWithTheReason(): void
    {
        $this->services->outbox()->enqueue(new EmailMessage('test', 'eva@example.cz', null, 'Předmět', '<p>x</p>', 'x'));

        $result = $this->worker($this->fakeSendmail(0), [], 'off');

        self::assertSame(['sent' => 0, 'failed' => 1], $result['json'], $result['stderr']);
        self::assertStringContainsString('chybí server SMTP a hosting nemá funkci mail()', (string) $this->outbox()[0]['last_error']);
        self::assertFileDoesNotExist($this->dir . '/mail.eml');
    }

    /** A sendmail stand-in: stores its arguments and the message, exits with $exit. */
    private function fakeSendmail(int $exit): string
    {
        $path = $this->dir . '/sendmail';
        $fail = $exit === 0 ? '' : "echo 'relay denied' >&2\n";
        file_put_contents($path, "#!/bin/sh\necho \"\$@\" > '{$this->dir}/args'\ncat > '{$this->dir}/mail.eml'\n{$fail}exit {$exit}\n");
        chmod($path, 0755);

        return $path;
    }

    /**
     * @param list<string> $ini extra php -d flags
     * @return array{json: mixed, stderr: string}
     */
    private function worker(string $sendmail, array $ini = [], string $method = ''): array
    {
        $cmd = [PHP_BINARY, '-d', 'sendmail_path=' . $sendmail . ' -t -i', ...$ini, dirname(__DIR__) . '/Support/local-mail-worker.php', $method];
        $proc = proc_open($cmd, [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes);
        self::assertIsResource($proc);
        $out = (string) stream_get_contents($pipes[1]);
        $err = (string) stream_get_contents($pipes[2]);
        proc_close($proc);

        return ['json' => json_decode($out, true), 'stderr' => $out . $err];
    }
}
