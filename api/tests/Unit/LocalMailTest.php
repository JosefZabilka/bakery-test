<?php

declare(strict_types=1);

namespace Bakery\Tests\Unit;

use Bakery\Mail\LocalMail;
use Bakery\Support\Config;
use PHPUnit\Framework\TestCase;

final class LocalMailTest extends TestCase
{
    public function testPrefersMailThenSendmail(): void
    {
        self::assertSame('mail', LocalMail::choose(true, true, '/usr/sbin/sendmail'));
        self::assertSame('mail', LocalMail::choose(true, false, null), 'mail() needs no binary check');
        self::assertSame('sendmail', LocalMail::choose(false, true, '/usr/sbin/sendmail'), 'mail() disabled by the host');
        self::assertNull(LocalMail::choose(false, true, null), 'no sendmail binary');
        self::assertNull(LocalMail::choose(false, false, '/usr/sbin/sendmail'), 'popen() disabled too');
    }

    public function testEnvCanForceAMethod(): void
    {
        $config = new Config([]);
        self::assertNull(LocalMail::method($config->with(['MAIL_LOCAL_METHOD' => 'off'])));
        self::assertSame('sendmail', LocalMail::method($config->with(['MAIL_LOCAL_METHOD' => 'Sendmail'])));
        self::assertSame('mail', LocalMail::method($config->with(['MAIL_LOCAL_METHOD' => 'mail'])));
        self::assertSame(function_exists('mail') ? 'mail' : LocalMail::method($config), LocalMail::method($config), 'empty = detect');
    }
}
