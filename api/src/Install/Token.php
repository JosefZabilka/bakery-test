<?php

declare(strict_types=1);

namespace Bakery\Install;

/** Shared-secret check for install.php (INSTALL_TOKEN) and cron.php (CRON_TOKEN). */
final class Token
{
    public const MIN_LENGTH = 20;

    /** A token shorter than MIN_LENGTH (or empty) switches the script off: nothing matches it. */
    public static function enabled(string $configured): bool
    {
        return strlen(trim($configured)) >= self::MIN_LENGTH;
    }

    public static function matches(string $configured, string $given): bool
    {
        return self::enabled($configured) && hash_equals(trim($configured), trim($given));
    }
}
