<?php

declare(strict_types=1);

// Router for PHP's built-in server: serves a built site (dist/) like public/.htaccess does on Apache,
// including /api/contact.php. Local use only:  php -S 127.0.0.1:8190 -t dist scripts/php-router.php
$root = (string) $_SERVER['DOCUMENT_ROOT'];
$path = rawurldecode((string) parse_url((string) $_SERVER['REQUEST_URI'], PHP_URL_PATH));

if ($path === '/api/contact.php') {
    return false;
}
if (str_starts_with($path, '/api/')) {
    http_response_code(403);

    return true;
}
if ($path !== '/' && str_ends_with($path, '/')) {
    header('Location: ' . rtrim($path, '/'), true, 301);

    return true;
}
if (!str_contains($path, '..') && $path !== '/' && is_file($root . $path)) {
    return false;
}
$page = $path === '/' ? '/index.html' : $path . '.html';
if (!str_contains($path, '..') && $path !== '/404' && is_file($root . $page)) {
    header('Content-Type: text/html; charset=utf-8');
    readfile($root . $page);

    return true;
}
http_response_code(404);
header('Content-Type: text/html; charset=utf-8');
readfile($root . '/404.html');

return true;
