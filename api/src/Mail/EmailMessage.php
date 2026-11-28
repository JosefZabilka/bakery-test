<?php

declare(strict_types=1);

namespace Bakery\Mail;

final class EmailMessage
{
    public function __construct(
        public readonly string $template,
        public readonly string $toEmail,
        public readonly ?string $toName,
        public readonly string $subject,
        public readonly string $html,
        public readonly string $text,
    ) {}
}
