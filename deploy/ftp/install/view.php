<?php

declare(strict_types=1);

namespace Bakery\InstallPage;

/*
 * Markup of the browser installer (Preloaf, light only). app.php decides which state to show;
 * this file only renders. No assets from outside: CSS (style.css), the logo (logo.svg) and the
 * icons are inlined, the fonts come from install/fonts/.
 */
final class View
{
    /** Turns the button into its loading state while the form posts; allowed by its CSP hash. */
    public const BUSY_SCRIPT = "document.querySelectorAll('form[data-busy]').forEach(function(f){f.addEventListener('submit',function(){var b=f.querySelector('button[type=submit]');b.disabled=true;b.setAttribute('aria-busy','true');b.classList.add('loading');b.querySelector('.label').textContent=f.getAttribute('data-busy');});});";

    /** Material Symbols Outlined (viewBox 0 -960 960 960). */
    private const ICONS = [
        'check_circle' => 'm421-298 283-283-46-45-237 237-120-120-45 45 165 166Zm59 218q-82 0-155-31.5t-127.5-86Q143-252 111.5-325T80-480q0-83 31.5-156t86-127Q252-817 325-848.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 82-31.5 155T763-197.5q-54 54.5-127 86T480-80Zm0-60q142 0 241-99.5T820-480q0-142-99-241t-241-99q-141 0-240.5 99T140-480q0 141 99.5 240.5T480-140Zm0-340Z',
        'error' => 'M503.5-289.48q9.5-9.48 9.5-23.5t-9.48-23.52q-9.48-9.5-23.5-9.5t-23.52 9.48q-9.5 9.48-9.5 23.5t9.48 23.52q9.48 9.5 23.5 9.5t23.52-9.48ZM453-433h60v-253h-60v253Zm27.27 353q-82.74 0-155.5-31.5Q252-143 197.5-197.5t-86-127.34Q80-397.68 80-480.5t31.5-155.66Q143-709 197.5-763t127.34-85.5Q397.68-880 480.5-880t155.66 31.5Q709-817 763-763t85.5 127Q880-563 880-480.27q0 82.74-31.5 155.5Q817-252 763-197.68q-54 54.31-127 86Q563-80 480.27-80Zm.23-60Q622-140 721-239.5t99-241Q820-622 721.19-721T480-820q-141 0-240.5 98.81T140-480q0 141 99.5 240.5t241 99.5Zm-.5-340Z',
        'warning' => 'm40-120 440-760 440 760H40Zm104-60h672L480-760 144-180Zm361.5-65.68q8.5-8.67 8.5-21.5 0-12.82-8.68-21.32-8.67-8.5-21.5-8.5-12.82 0-21.32 8.68-8.5 8.67-8.5 21.5 0 12.82 8.68 21.32 8.67 8.5 21.5 8.5 12.82 0 21.32-8.68ZM454-348h60v-224h-60v224Zm26-122Z',
        'expand_more' => 'M480-344 240-584l43-43 197 197 197-197 43 43-240 240Z',
        'arrow_forward' => 'M686-450H160v-60h526L438-758l42-42 320 320-320 320-42-42 248-248Z',
        'progress_activity' => 'M323-111q-73-31-127-85t-85-127q-31-73-31-157t31-157q31-73 85-127t127-85q73-31 157-31 12 0 21 9t9 21q0 12-9 21t-21 9q-141 0-240.5 99.5T140-480q0 141 99.5 240.5T480-140q141 0 240.5-99.5T820-480q0-12 9-21t21-9q12 0 21 9t9 21q0 84-31 157t-85 127q-54 54-127 85T480-80q-84 0-157-31Z',
    ];

    public static function e(string $s): string
    {
        return htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    }

    public static function csp(): string
    {
        $hash = base64_encode(hash('sha256', self::BUSY_SCRIPT, true));

        return "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; script-src 'sha256-{$hash}'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'";
    }

    public static function icon(string $name, int $size, string $class = ''): string
    {
        return '<svg class="i' . ($class !== '' ? ' ' . $class : '') . '" width="' . $size . '" height="' . $size
            . '" viewBox="0 -960 960 960" aria-hidden="true" focusable="false"><path d="' . self::ICONS[$name] . '"/></svg>';
    }

    /** The whole document. $main is HTML; $script adds the loading-button script (I06). */
    public static function page(string $title, string $main, bool $script = false): string
    {
        return '<!doctype html><html lang="cs"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
            . '<meta name="robots" content="noindex"><title>' . self::e($title) . ' – Preloaf</title>'
            . '<style>' . (string) file_get_contents(__DIR__ . '/style.css') . '</style></head><body>'
            . '<header class="top"><span class="logo" role="img" aria-label="Preloaf">' . self::logo() . '</span><span class="top-label">Instalace</span></header>'
            . '<main>' . $main . '</main>'
            . ($script ? '<script>' . self::BUSY_SCRIPT . '</script>' : '')
            . '</body></html>';
    }

    private static function logo(): string
    {
        $svg = (string) file_get_contents(__DIR__ . '/logo.svg');

        return (string) preg_replace(['/<\?xml[^>]*>/', '/<title>.*?<\/title>/s', '/<svg /'], ['', '', '<svg aria-hidden="true" focusable="false" '], $svg, 1);
    }

    /** H1 + optional lead (HTML). */
    public static function title(string $h1, string $leadHtml = ''): string
    {
        return '<div class="title"><h1>' . self::e($h1) . '</h1>' . ($leadHtml !== '' ? '<p class="lead">' . $leadHtml . '</p>' : '') . '</div>';
    }

    /** Alert: tone danger|warning, title and body as HTML. $live = role="alert" (shown after a POST). */
    public static function alert(string $tone, string $titleHtml, string $textHtml = '', bool $live = false): string
    {
        return '<div class="alert ' . $tone . '"' . ($live ? ' role="alert"' : '') . '>'
            . self::icon($tone === 'danger' ? 'error' : 'warning', 20)
            . '<div class="alert-body"><p class="alert-title">' . $titleHtml . '</p>'
            . ($textHtml !== '' ? '<p class="alert-text">' . $textHtml . '</p>' : '') . '</div></div>';
    }

    /** @param array<array{label:string, ok:bool, detail:string, optional?:bool}> $checks */
    public static function checks(array $checks): string
    {
        return '<ul class="checks">' . implode('', array_map(
            static function (array $c): string {
                $state = $c['ok'] ? 'ok' : (($c['optional'] ?? false) ? 'warn' : 'bad');

                return '<li class="check ' . $state . '">'
                    . self::icon(['ok' => 'check_circle', 'warn' => 'warning', 'bad' => 'error'][$state], 24)
                    . '<div><strong><span class="sr">' . ['ok' => 'Splněno: ', 'warn' => 'Upozornění: ', 'bad' => 'Nesplněno: '][$state] . '</span>' . self::e($c['label']) . '</strong>'
                    . '<span class="small">' . self::e($c['detail']) . '</span></div></li>';
            },
            $checks,
        )) . '</ul>';
    }

    /**
     * Collapsed summary of passing server checks (open on the first visit).
     *
     * @param array<array{label:string, ok:bool, detail:string, optional?:bool}> $checks
     */
    public static function checksSummary(array $checks, bool $open): string
    {
        return '<details class="card"' . ($open ? ' open' : '') . '><summary>' . self::icon('check_circle', 24)
            . '<span>Kontrola serveru: ' . (in_array(false, array_column($checks, 'ok'), true) ? 'vše potřebné v pořádku, jedno upozornění' : 'vše v pořádku') . '</span>' . self::icon('expand_more', 24, 'chev') . '</summary>'
            . self::checks($checks) . '</details>';
    }

    /** Card with overline + h2 + optional description, then $body (HTML). */
    public static function card(string $overline, string $h2, string $descHtml, string $body, string $id = ''): string
    {
        return '<section class="card"' . ($id !== '' ? ' aria-labelledby="' . $id . '"' : '') . '><div class="card-head">'
            . ($overline !== '' ? '<p class="overline">' . self::e($overline) . '</p>' : '')
            . '<h2' . ($id !== '' ? ' id="' . $id . '"' : '') . '>' . self::e($h2) . '</h2>'
            . ($descHtml !== '' ? '<p class="desc">' . $descHtml . '</p>' : '') . '</div>' . $body . '</section>';
    }

    /**
     * One input. $type password-new = password that is never refilled; every password is empty after a POST.
     *
     * @param array<string, string> $values
     * @param array<string, string> $errors
     * @param array<string, string> $attrs
     */
    public static function field(array $values, array $errors, string $name, string $label, string $type, string $autocomplete, string $hintHtml = '', array $attrs = []): string
    {
        $error = $errors[$name] ?? '';
        $describedBy = $error !== '' ? "{$name}-err" : ($hintHtml !== '' ? "{$name}-hint" : '');
        $value = str_starts_with($type, 'password') ? '' : ($values[$name] ?? '');
        $extra = '';
        foreach ($attrs as $k => $v) {
            $extra .= ' ' . $k . '="' . self::e($v) . '"';
        }

        return '<div class="field' . ($name === 'dbPort' ? ' port' : '') . '"><label for="' . $name . '">' . self::e($label) . '</label>'
            . '<input id="' . $name . '" name="' . $name . '" type="' . ($type === 'password-new' ? 'password' : $type) . '" autocomplete="' . $autocomplete . '"'
            . ($name !== 'dbPass' ? ' required' : '') . ' value="' . self::e($value) . '"' . $extra
            . ($error !== '' ? ' aria-invalid="true"' : '') . ($describedBy !== '' ? ' aria-describedby="' . $describedBy . '"' : '') . '>'
            . ($error !== ''
                ? '<p class="err" id="' . $name . '-err">' . self::icon('error', 16) . '<span>' . self::e($error) . '</span></p>'
                : ($hintHtml !== '' ? '<p class="hint" id="' . $name . '-hint">' . $hintHtml . '</p>' : ''))
            . '</div>';
    }

    public static function button(string $label, string $variant = 'primary', string $icon = ''): string
    {
        return '<button type="submit" class="btn btn-' . $variant . '">' . self::icon('progress_activity', 20, 'spin')
            . '<span class="label">' . self::e($label) . '</span>' . ($icon !== '' ? self::icon($icon, 20) : '') . '</button>';
    }

    public static function link(string $href, string $label, string $variant = 'primary', string $icon = ''): string
    {
        return '<a class="btn btn-' . $variant . '" href="' . self::e($href) . '"><span>' . self::e($label) . '</span>'
            . ($icon !== '' ? self::icon($icon, 20) : '') . '</a>';
    }

    /** Admin output box ("Výpis pro správce"). */
    public static function code(string $output): string
    {
        return '<div class="code"><p class="code-title">Výpis pro správce</p><pre>' . self::e($output) . '</pre></div>';
    }

    /** Result card: mark tone success|warning|danger, H1, lead (HTML), then $body (HTML). */
    public static function status(string $tone, string $h1, string $leadHtml, string $body = ''): string
    {
        $icon = ['success' => 'check_circle', 'warning' => 'warning', 'danger' => 'error'][$tone];

        return '<section class="card status"><div class="status-head"><div class="mark ' . $tone . '">' . self::icon($icon, 28) . '</div>'
            . '<h1>' . self::e($h1) . '</h1><p class="lead">' . $leadHtml . '</p></div>' . $body . '</section>';
    }

    /**
     * Numbered "Co dál" list; items are HTML.
     *
     * @param list<string> $items
     */
    public static function next(array $items): string
    {
        $html = '';
        foreach ($items as $i => $item) {
            $html .= '<li><span class="num" aria-hidden="true">' . ($i + 1) . '</span><span>' . $item . '</span></li>';
        }

        return '<div class="section"><h2>Co dál</h2><ol class="next">' . $html . '</ol></div>';
    }

    /** "1 změnu", "3 změny", "5 změn" (Czech plural, accusative). */
    public static function changes(int $n): string
    {
        $word = match (true) {
            $n === 1 => 'změnu',
            $n >= 2 && $n <= 4 => 'změny',
            default => 'změn',
        };

        return $n . ' ' . $word;
    }
}
