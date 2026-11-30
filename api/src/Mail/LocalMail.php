<?php

declare(strict_types=1);

namespace Bakery\Mail;

use Bakery\Support\Config;

/**
 * Sending without an SMTP server: the hosting's PHP mail() or, when the host disabled mail(),
 * its sendmail binary. .env MAIL_LOCAL_METHOD forces one (mail | sendmail | off); empty = detect.
 */
final class LocalMail
{
    public const DEFAULT_SENDMAIL = '/usr/sbin/sendmail';

    /** @return 'mail'|'sendmail'|null null = this host can't send without SMTP */
    public static function method(Config $config): ?string
    {
        $forced = strtolower(trim($config->get('MAIL_LOCAL_METHOD', '')));

        return match ($forced) {
            'off' => null,
            'mail', 'sendmail' => $forced,
            default => self::detect(),
        };
    }

    /** @return 'mail'|'sendmail'|null what this PHP can use (disable_functions hides disabled functions) */
    public static function detect(): ?string
    {
        return self::choose(function_exists('mail'), function_exists('popen'), self::sendmailBinary());
    }

    /** @return 'mail'|'sendmail'|null */
    public static function choose(bool $mailFunction, bool $popen, ?string $sendmail): ?string
    {
        if ($mailFunction) {
            return 'mail';
        }

        return $popen && $sendmail !== null ? 'sendmail' : null;
    }

    /** The executable from php.ini sendmail_path (or the usual path), null when it isn't there. */
    public static function sendmailBinary(): ?string
    {
        $ini = trim((string) ini_get('sendmail_path'));
        $binary = $ini === '' ? self::DEFAULT_SENDMAIL : (string) strtok($ini, ' ');

        return @is_executable($binary) ? $binary : null;
    }
}
