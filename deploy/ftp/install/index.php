<?php
/*
 * Browser installer of the FTP package (docs/install-ftp.md): https://<domain>/install/
 * This file only checks the PHP version with syntax every PHP can read, so an old PHP gets a
 * readable message instead of a parse error; the installer itself is app.php (markup in view.php).
 * The old-PHP page reuses style.css and logo.svg as plain strings.
 */
if (PHP_VERSION_ID < 80300) {
    header('Content-Type: text/html; charset=utf-8', true, 500);
    header('Cache-Control: no-store');
    header('X-Robots-Tag: noindex, nofollow');
    header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'");
    $logo = (string) file_get_contents(dirname(__FILE__) . '/logo.svg');
    $logo = preg_replace(array('/<title>.*?<\/title>/s', '/<svg /'), array('', '<svg aria-hidden="true" focusable="false" '), $logo, 1);
    echo '<!doctype html><html lang="cs"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
        '<meta name="robots" content="noindex"><title>Hosting má starší PHP – Preloaf</title><style>',
        (string) file_get_contents(dirname(__FILE__) . '/style.css'),
        '</style></head><body><header class="top"><span class="logo" role="img" aria-label="Preloaf">', $logo,
        '</span><span class="top-label">Instalace</span></header><main><section class="card status"><div class="status-head">',
        '<div class="mark warning"><svg class="i" width="28" height="28" viewBox="0 -960 960 960" aria-hidden="true" focusable="false"><path d="',
        'm40-120 440-760 440 760H40Zm104-60h672L480-760 144-180Zm361.5-65.68q8.5-8.67 8.5-21.5 0-12.82-8.68-21.32-8.67-8.5-21.5-8.5-12.82 0-21.32 8.68-8.5 8.67-8.5 21.5 0 12.82 8.68 21.32 8.67 8.5 21.5 8.5 12.82 0 21.32-8.68ZM454-348h60v-224h-60v224Zm26-122Z',
        '"/></svg></div><h1>Hosting má starší PHP</h1><p class="lead">Hosting má PHP ',
        htmlspecialchars(PHP_VERSION), '. Aplikace potřebuje PHP 8.3 nebo novější: přepněte verzi PHP ',
        'v&nbsp;administraci hostingu a&nbsp;stránku načtěte znovu.</p></div><div class="actions">',
        '<a class="btn btn-secondary" href="', htmlspecialchars((string) parse_url(isset($_SERVER['REQUEST_URI']) ? $_SERVER['REQUEST_URI'] : '/install/', PHP_URL_PATH)),
        '"><span>Zkontrolovat znovu</span></a></div></section></main></body></html>';
    return;
}
require __DIR__ . '/app.php';
