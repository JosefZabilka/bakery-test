<?php

declare(strict_types=1);

namespace Bakery\Support;

use Dotenv\Dotenv;

/** Settings from .env, overridden by real environment variables (tests, CI). */
final class Config
{
    /** @param array<string, string> $values */
    public function __construct(private readonly array $values) {}

    public static function load(string $dir): self
    {
        $values = is_file($dir . '/.env') ? Dotenv::parse((string) file_get_contents($dir . '/.env')) : [];
        $values = array_map(static fn($v): string => (string) $v, $values);
        foreach (getenv() as $key => $value) {
            $values[$key] = $value;
        }

        return new self($values);
    }

    /** @param array<string, string> $overrides */
    public function with(array $overrides): self
    {
        return new self(array_merge($this->values, $overrides));
    }

    public function get(string $key, ?string $default = null): string
    {
        $value = $this->values[$key] ?? $default;
        if ($value === null) {
            throw new \RuntimeException("Missing configuration value {$key}");
        }

        return $value;
    }

    public function bool(string $key, bool $default = false): bool
    {
        $value = $this->values[$key] ?? null;

        return $value === null ? $default : filter_var($value, FILTER_VALIDATE_BOOLEAN);
    }

    public function int(string $key, int $default): int
    {
        $value = $this->values[$key] ?? null;

        return $value !== null && preg_match('/^\d+$/', trim($value)) === 1 ? (int) $value : $default;
    }

    /**
     * A directory setting: empty = $default; a relative value is resolved against $root (the api
     * folder), so a hosting .env can say MEDIA_DIR=../media without knowing the absolute path.
     */
    public function path(string $key, string $root, string $default): string
    {
        $value = trim($this->values[$key] ?? '');
        if ($value === '') {
            return $default;
        }
        if (str_starts_with($value, '/') || preg_match('#^[A-Za-z]:[\\\\/]#', $value) === 1) {
            return $value;
        }

        return rtrim($root, '/') . '/' . $value;
    }

    /** @return list<string> */
    public function list(string $key): array
    {
        return array_values(array_filter(array_map('trim', explode(',', $this->get($key, '')))));
    }
}
