<?php

declare(strict_types=1);

namespace Bakery\Http;

/** An error the client is meant to see: JSON {error: {code, message, fields?}} with a status. */
final class ApiError extends \RuntimeException
{
    /**
     * @param array<string, string> $fields field → Czech message
     * @param array<string, mixed>  $extra  extra keys in the error object
     * @param array<string, string> $headers
     */
    public function __construct(
        public readonly int $status,
        public readonly string $errorCode,
        string $message,
        public readonly array $fields = [],
        public readonly array $extra = [],
        public readonly array $headers = [],
    ) {
        parent::__construct($message);
    }

    /** @param array<string, string> $fields */
    public static function validation(array $fields): self
    {
        return new self(422, 'validation_failed', 'Zkontrolujte zvýrazněná pole.', $fields);
    }
}
