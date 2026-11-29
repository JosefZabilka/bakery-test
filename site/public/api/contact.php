<?php

declare(strict_types=1);

// POST /api/contact.php: the contact form of the Preloaf website (see lib/ContactForm.php).
require __DIR__ . '/lib/ContactForm.php';

/** @var array{to?: string, from?: string, storage: string, rate_limit?: int} $config */
$config = require __DIR__ . '/config.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

$input = file_get_contents('php://input', false, null, 0, 20001);
[$status, $answer] = (new ContactForm($config))->handle(
    (string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'),
    (string) ($_SERVER['CONTENT_TYPE'] ?? ''),
    $input === false ? '' : $input,
    (string) ($_SERVER['REMOTE_ADDR'] ?? ''),
    isset($_SERVER['HTTP_ORIGIN']) ? (string) $_SERVER['HTTP_ORIGIN'] : null,
    (string) ($_SERVER['HTTP_HOST'] ?? ''),
);
if ($status === 405) {
    header('Allow: POST');
}
http_response_code($status);
echo json_encode($answer, JSON_UNESCAPED_UNICODE);
