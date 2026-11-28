<?php

declare(strict_types=1);

namespace Bakery\Mail;

interface Mailer
{
    /** @throws \Throwable when the message could not be handed over */
    public function send(EmailMessage $message): void;
}
