<?php

declare(strict_types=1);

namespace Bakery\Tests\Support;

use Bakery\Mail\EmailMessage;
use Bakery\Mail\Mailer;

final class FakeMailer implements Mailer
{
    /** @var list<EmailMessage> */
    public array $sent = [];
    public int $failuresLeft = 0;

    public function send(EmailMessage $message): void
    {
        if ($this->failuresLeft > 0) {
            $this->failuresLeft--;
            throw new \RuntimeException('SMTP connect() failed');
        }
        $this->sent[] = $message;
    }
}
