<?php

declare(strict_types=1);

namespace Bakery\Settings;

/**
 * Normalises one submitted value per its registry type. Returns the stored string, or throws
 * \InvalidArgumentException with the Czech field message.
 *
 * @phpstan-import-type Def from SettingsSchema
 */
final class SettingsValidator
{
    public const MAX_ORIGINS = 20;

    /** @param Def $def */
    public static function normalise(array $def, mixed $value): string
    {
        return match ($def['type']) {
            'string', 'text' => self::text($def, $value),
            'secret' => self::secret($def, $value),
            'zip' => self::zip($value),
            'phone' => self::phone($value),
            'email' => self::email($value),
            'ico' => self::ico($value),
            'dic' => self::dic($value),
            'color' => self::color($value),
            'int' => self::int($def, $value),
            'enum' => self::enum($def, $value),
            'url' => self::url($value),
            'host' => self::host($value),
            'origins' => self::origins($value),
            default => throw new \InvalidArgumentException('Tuto hodnotu nejde uložit tímto formulářem.'),
        };
    }

    /** WCAG contrast ratio of white text on the colour (#RRGGBB). */
    public static function contrastOnWhite(string $hex): float
    {
        $channel = static function (string $two): float {
            $c = hexdec($two) / 255;

            return $c <= 0.03928 ? $c / 12.92 : (($c + 0.055) / 1.055) ** 2.4;
        };
        $l = 0.2126 * $channel(substr($hex, 1, 2)) + 0.7152 * $channel(substr($hex, 3, 2)) + 0.0722 * $channel(substr($hex, 5, 2));

        return 1.05 / ($l + 0.05);
    }

    /** "https://host[:port]" in lower case, or null when it isn't a bare origin. */
    public static function origin(string $value): ?string
    {
        $value = strtolower(trim($value));
        if (str_ends_with($value, '/')) {
            $value = substr($value, 0, -1);
        }
        if (preg_match('#^(https?)://([a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*)(:([0-9]{1,5}))?$#', $value, $m) !== 1) {
            return null;
        }
        $port = isset($m[7]) ? (int) $m[7] : null;
        if ($port !== null && ($port < 1 || $port > 65535)) {
            return null;
        }
        if ($m[1] === 'http' && !self::isLocal($m[2])) {
            return null;
        }

        return $value;
    }

    /** Origin part of a URL ("https://x.cz/a" → "https://x.cz"), or null. */
    public static function originOf(string $url): ?string
    {
        $parts = parse_url(trim($url));
        if (!is_array($parts) || !isset($parts['scheme'], $parts['host'])) {
            return null;
        }

        return strtolower($parts['scheme'] . '://' . $parts['host']) . (isset($parts['port']) ? ':' . $parts['port'] : '');
    }

    private static function isLocal(string $host): bool
    {
        return in_array($host, ['localhost', '127.0.0.1'], true) || str_ends_with($host, '.test') || str_ends_with($host, '.localhost');
    }

    /** @param Def $def */
    private static function text(array $def, mixed $value): string
    {
        if (!is_string($value)) {
            throw new \InvalidArgumentException('Hodnota musí být text.');
        }
        $value = $def['type'] === 'text' ? trim(str_replace("\r\n", "\n", $value)) : trim($value);
        if ($def['type'] !== 'text' && preg_match('/[\x00-\x1F\x7F]/', $value) === 1) {
            throw new \InvalidArgumentException('Text nesmí obsahovat zalomení řádku.');
        }
        if (preg_match('//u', $value) !== 1) {
            throw new \InvalidArgumentException('Text má neplatné znaky.');
        }
        if (($def['required'] ?? false) && $value === '') {
            throw new \InvalidArgumentException('Vyplňte ' . mb_strtolower($def['label']) . '.');
        }
        $max = $def['max'] ?? 1000;
        if (mb_strlen($value) > $max) {
            throw new \InvalidArgumentException("Nejvýše {$max} znaků.");
        }

        return $value;
    }

    /** @param Def $def */
    private static function secret(array $def, mixed $value): string
    {
        if (!is_string($value) || preg_match('/[\x00-\x1F\x7F]/', $value) === 1 || preg_match('//u', $value) !== 1) {
            throw new \InvalidArgumentException('Heslo má neplatné znaky.');
        }
        if (strlen($value) > ($def['max'] ?? 200)) {
            throw new \InvalidArgumentException('Heslo je příliš dlouhé.');
        }

        return $value;
    }

    private static function zip(mixed $value): string
    {
        $digits = is_string($value) ? str_replace(' ', '', trim($value)) : '';
        if ($digits === '' && is_string($value)) {
            return '';
        }
        if (preg_match('/^[0-9]{5}$/', $digits) !== 1) {
            throw new \InvalidArgumentException('PSČ má 5 číslic, např. 616 00.');
        }

        return substr($digits, 0, 3) . ' ' . substr($digits, 3);
    }

    private static function phone(mixed $value): string
    {
        if (!is_string($value)) {
            throw new \InvalidArgumentException('Hodnota musí být text.');
        }
        $digits = (string) preg_replace('/[\s\-\/]/', '', $value);
        if ($digits === '') {
            return '';
        }
        if (preg_match('/^(?:\+420|00420)?([0-9]{9})$/', $digits, $m) !== 1) {
            throw new \InvalidArgumentException('Zadejte české telefonní číslo, např. +420 777 123 456.');
        }

        return '+420 ' . implode(' ', str_split($m[1], 3));
    }

    private static function email(mixed $value): string
    {
        if (!is_string($value)) {
            throw new \InvalidArgumentException('Hodnota musí být text.');
        }
        $value = trim($value);
        if ($value !== '' && (strlen($value) > 190 || filter_var($value, FILTER_VALIDATE_EMAIL) === false)) {
            throw new \InvalidArgumentException('Zadejte platný e-mail, např. objednavky@pekarna.cz.');
        }

        return $value;
    }

    private static function ico(mixed $value): string
    {
        $value = is_string($value) ? str_replace(' ', '', trim($value)) : null;
        if ($value === '') {
            return '';
        }
        if ($value === null || preg_match('/^[0-9]{8}$/', $value) !== 1) {
            throw new \InvalidArgumentException('IČO má 8 číslic.');
        }
        $sum = 0;
        for ($i = 0; $i < 7; ++$i) {
            $sum += (int) $value[$i] * (8 - $i);
        }
        $check = (11 - $sum % 11) % 10;
        if ($check !== (int) $value[7]) {
            throw new \InvalidArgumentException('IČO nemá platný kontrolní součet. Zkontrolujte číslice.');
        }

        return $value;
    }

    private static function dic(mixed $value): string
    {
        $value = is_string($value) ? strtoupper(str_replace(' ', '', trim($value))) : null;
        if ($value === '') {
            return '';
        }
        if ($value === null || preg_match('/^CZ[0-9]{8,10}$/', $value) !== 1) {
            throw new \InvalidArgumentException('DIČ má tvar CZ a 8 až 10 číslic.');
        }

        return $value;
    }

    private static function color(mixed $value): string
    {
        $value = is_string($value) ? strtoupper(trim($value)) : '';
        if (preg_match('/^#[0-9A-F]{6}$/', $value) !== 1) {
            throw new \InvalidArgumentException('Zadejte barvu jako #RRGGBB.');
        }
        $ratio = self::contrastOnWhite($value);
        if ($ratio < 4.5) {
            throw new \InvalidArgumentException(sprintf('Bílý text má na této barvě kontrast jen %s : 1, potřeba je aspoň 4,5 : 1. Zvolte tmavší odstín.', number_format(floor($ratio * 10) / 10, 1, ',', '')));
        }

        return $value;
    }

    /** @param Def $def */
    private static function int(array $def, mixed $value): string
    {
        if (is_string($value) && preg_match('/^[0-9]{1,9}$/', trim($value)) === 1) {
            $value = (int) $value;
        }
        $min = $def['min'] ?? 0;
        $max = $def['max'] ?? PHP_INT_MAX;
        if (!is_int($value) || $value < $min || $value > $max) {
            throw new \InvalidArgumentException("Zadejte celé číslo {$min} až {$max}.");
        }

        return (string) $value;
    }

    /** @param Def $def */
    private static function enum(array $def, mixed $value): string
    {
        if (!is_string($value) || !in_array($value, $def['values'] ?? [], true)) {
            throw new \InvalidArgumentException('Vyberte jednu z nabízených možností.');
        }

        return $value;
    }

    private static function url(mixed $value): string
    {
        if (!is_string($value)) {
            throw new \InvalidArgumentException('Hodnota musí být text.');
        }
        $value = rtrim(trim($value), '/');
        if ($value === '') {
            return '';
        }
        $origin = self::originOf($value);
        $parts = parse_url($value);
        $path = is_array($parts) ? ($parts['path'] ?? '') : '';
        if ($origin === null || self::origin($origin) === null || isset($parts['query']) || isset($parts['fragment']) || isset($parts['user'])
            || preg_match('#^(/[A-Za-z0-9._~-]+)*$#', $path) !== 1 || strlen($value) > 255) {
            throw new \InvalidArgumentException('Zadejte adresu ve tvaru https://www.vasepekarna.cz.');
        }

        return $origin . $path;
    }

    private static function host(mixed $value): string
    {
        $value = is_string($value) ? strtolower(trim($value)) : null;
        if ($value === '') {
            return '';
        }
        if ($value === null || strlen($value) > 190 || (filter_var($value, FILTER_VALIDATE_IP) === false
            && preg_match('/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/', $value) !== 1)) {
            throw new \InvalidArgumentException('Zadejte adresu serveru, např. smtp.seznam.cz.');
        }

        return $value;
    }

    private static function origins(mixed $value): string
    {
        if (!is_array($value) || !array_is_list($value)) {
            throw new \InvalidArgumentException('Seznam domén má neplatný tvar.');
        }
        if (count($value) > self::MAX_ORIGINS) {
            throw new \InvalidArgumentException('Nejvýše ' . self::MAX_ORIGINS . ' domén.');
        }
        $out = [];
        foreach ($value as $item) {
            $origin = is_string($item) ? self::origin($item) : null;
            if ($origin === null) {
                throw new \InvalidArgumentException(sprintf('„%s“ není platná doména. Zadejte ji jako https://www.vaseweb.cz, bez cesty za lomítkem.', is_string($item) ? mb_substr($item, 0, 80) : '?'));
            }
            if (in_array($origin, $out, true)) {
                throw new \InvalidArgumentException("Doména {$origin} je v seznamu dvakrát.");
            }
            $out[] = $origin;
        }

        return (string) json_encode($out, JSON_UNESCAPED_SLASHES);
    }
}
