<?php
/*
 * Browser installer of the FTP package (docs/install-ftp.md): https://<domain>/install/
 * This file only checks the PHP version with syntax every PHP can read, so an old PHP gets a
 * readable message instead of a parse error; the installer itself is app.php.
 */
if (PHP_VERSION_ID < 80300) {
    header('Content-Type: text/html; charset=utf-8', true, 500);
    echo '<!doctype html><html lang="cs"><meta charset="utf-8"><title>Instalace</title>',
        '<p style="font:16px system-ui,sans-serif;max-width:40rem;margin:2rem auto">Hosting má PHP ',
        htmlspecialchars(PHP_VERSION), '. Aplikace potřebuje PHP 8.3 nebo novější: přepněte verzi PHP ',
        'v administraci hostingu a stránku načtěte znovu.</p></html>';
    return;
}
require __DIR__ . '/app.php';
