<?php

declare(strict_types=1);

// Tests of public/api/lib/ContactForm.php (plain PHP, run by `npm test -w site`).
require __DIR__ . '/../public/api/lib/ContactForm.php';

$failures = 0;
$count = 0;
function check(bool $ok, string $what): void
{
    global $failures, $count;
    ++$count;
    if (!$ok) {
        ++$failures;
        fwrite(STDERR, "FAIL: {$what}\n");
    }
}

function tempDir(): string
{
    $dir = sys_get_temp_dir() . '/preloaf-contact-' . bin2hex(random_bytes(6));
    mkdir($dir);

    return $dir;
}

function removeDir(string $dir): void
{
    if (!is_dir($dir)) {
        return;
    }
    foreach (new RecursiveIteratorIterator(new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS), RecursiveIteratorIterator::CHILD_FIRST) as $f) {
        $f->isDir() ? rmdir($f->getPathname()) : unlink($f->getPathname());
    }
    rmdir($dir);
}

$valid = ['name' => 'Jana Nováková', 'email' => 'jana@pekarna.cz', 'bakery' => 'Pekárna Na Rohu', 'message' => "Dobrý den,\r\nzajímá nás instalace.", 'consent' => true];
$json = static fn (array $d): string => (string) json_encode($d, JSON_UNESCAPED_UNICODE);
$now = 1_800_000_000;
$clock = static function () use (&$now): int {
    return $now;
};

// 1. A valid message is stored and mailed, with a safe subject and Reply-To.
$dir = tempDir();
$mails = [];
$form = new ContactForm(['to' => 'info@preloaf.cz', 'storage' => $dir], function (...$args) use (&$mails): bool {
    $mails[] = $args;

    return true;
}, $clock);
[$status, $body] = $form->handle('POST', 'application/json', $json($valid), '10.0.0.1', 'https://preloaf.cz', 'preloaf.cz');
check($status === 200 && $body === ['ok' => true], 'valid message answers 200 ok');
$files = glob($dir . '/messages-*.jsonl') ?: [];
check(count($files) === 1, 'message stored in one monthly file');
$stored = json_decode(trim((string) file_get_contents($files[0] ?? '')), true);
check(($stored['message'] ?? '') === "Dobrý den,\nzajímá nás instalace.", 'line endings normalised, text kept');
check(($stored['ip'] ?? '') === hash('sha256', '10.0.0.1'), 'IP stored only as a hash');
check(count($mails) === 1 && $mails[0][0] === 'info@preloaf.cz', 'mailed to the configured address');
check(str_contains($mails[0][3] ?? '', "Reply-To: jana@pekarna.cz\r\nMIME-Version"), 'Reply-To is the visitor');
check(str_contains($mails[0][3] ?? '', 'From: Preloaf web <web@preloaf.cz>'), 'From defaults to web@ the host');
check(str_starts_with($mails[0][1] ?? '', '=?UTF-8?B?'), 'subject encoded');
removeDir($dir);

// 2. Validation: every field code, nothing stored.
$dir = tempDir();
$form = new ContactForm(['to' => '', 'storage' => $dir], fn (): bool => true, $clock);
[$status, $body] = $form->handle('POST', 'application/json', $json(['name' => ' ', 'email' => '', 'message' => '']), '10.0.0.2', null, 'preloaf.cz');
check($status === 422 && $body['errors'] === ['name' => 'required', 'email' => 'required', 'message' => 'required', 'consent' => 'required'], 'empty form: required errors');
[, $body] = $form->handle('POST', 'application/json', $json(['email' => 'jana@pekarna'] + $valid), '10.0.0.2', null, 'preloaf.cz');
check(($body['errors'] ?? null) === ['email' => 'email'], 'e-mail without a domain ending');
[, $body] = $form->handle('POST', 'application/json', $json(['email' => 'jana.pekarna.cz'] + $valid), '10.0.0.2', null, 'preloaf.cz');
check(($body['errors'] ?? null) === ['email' => 'email'], 'e-mail without @');
[, $body] = $form->handle('POST', 'application/json', $json(['name' => "Jana\r\nBcc: x@y.cz"] + $valid), '10.0.0.2', null, 'preloaf.cz');
check(($body['errors'] ?? null) === ['name' => 'invalid'], 'header injection in the name refused');
[, $body] = $form->handle('POST', 'application/json', $json(['message' => str_repeat('ř', 4000) . str_repeat('x', 1001)] + $valid), '10.0.0.2', null, 'preloaf.cz');
check(($body['errors'] ?? null) === ['message' => 'too_long'], 'message over 5000 characters');
[, $body] = $form->handle('POST', 'application/json', $json(['consent' => 'true'] + $valid), '10.0.0.2', null, 'preloaf.cz');
check(($body['errors'] ?? null) === ['consent' => 'required'], 'consent must be the boolean true');
check(glob($dir . '/messages-*.jsonl') === [], 'invalid messages are not stored');

// 3. Method, content type, origin, size, bad JSON.
check($form->handle('GET', '', '', '1', null, 'preloaf.cz')[0] === 405, 'GET → 405');
check($form->handle('POST', 'application/x-www-form-urlencoded', 'name=x', '1', null, 'preloaf.cz')[0] === 415, 'form encoding → 415');
check($form->handle('POST', 'application/json', $json($valid), '1', 'https://evil.example', 'preloaf.cz')[0] === 403, 'foreign Origin → 403');
check($form->handle('POST', 'application/json', $json($valid), '1', 'http://localhost:4190', 'localhost:4190')[0] === 200, 'same Origin with port → 200');
check($form->handle('POST', 'application/json', str_repeat('x', 20001), '1', null, 'preloaf.cz')[0] === 413, 'huge body → 413');
check($form->handle('POST', 'application/json', '{nope', '1', null, 'preloaf.cz')[0] === 422, 'broken JSON → 422');
removeDir($dir);

// 4. Honeypot: answers ok, stores and sends nothing.
$dir = tempDir();
$sent = 0;
$form = new ContactForm(['to' => 'info@preloaf.cz', 'storage' => $dir], function () use (&$sent): bool {
    ++$sent;

    return true;
}, $clock);
[$status] = $form->handle('POST', 'application/json', $json(['web' => 'https://spam.example'] + $valid), '10.0.0.3', null, 'preloaf.cz');
check($status === 200 && $sent === 0 && glob($dir . '/messages-*.jsonl') === [], 'honeypot: ok answer, nothing stored or sent');

// 5. Rate limit: 5 per IP and hour, then 429; another IP and the next hour pass.
for ($i = 0; $i < 5; ++$i) {
    $form->handle('POST', 'application/json', $json($valid), '10.0.0.4', null, 'preloaf.cz');
}
check($form->handle('POST', 'application/json', $json($valid), '10.0.0.4', null, 'preloaf.cz')[0] === 429, 'sixth message within an hour → 429');
check($form->handle('POST', 'application/json', $json($valid), '10.0.0.5', null, 'preloaf.cz')[0] === 200, 'other IP still passes');
$now += 3601;
check($form->handle('POST', 'application/json', $json($valid), '10.0.0.4', null, 'preloaf.cz')[0] === 200, 'an hour later it passes again');
removeDir($dir);

// 6. Mail failure keeps the message (200); storage failure answers 500.
$dir = tempDir();
$form = new ContactForm(['to' => 'info@preloaf.cz', 'storage' => $dir], fn (): bool => false, $clock);
$log = ini_set('error_log', $dir . '/php-error.log');
[$status] = $form->handle('POST', 'application/json', $json($valid), '10.0.0.6', null, 'preloaf.cz');
check($status === 200 && count(glob($dir . '/messages-*.jsonl') ?: []) === 1, 'mail() failure: message kept, 200');
$blocked = $dir . '/file-not-dir';
file_put_contents($blocked, 'x');
$form = new ContactForm(['to' => '', 'storage' => $blocked], fn (): bool => true, $clock);
[$status, $body] = $form->handle('POST', 'application/json', $json($valid), '10.0.0.7', null, 'preloaf.cz');
check($status === 500 && $body === ['error' => 'not_stored'], 'storage not writable → 500');
ini_set('error_log', $log === false ? '' : $log);
removeDir($dir);

echo $failures === 0 ? "contact-test.php: {$count} checks passed\n" : "contact-test.php: {$failures} of {$count} checks failed\n";
exit($failures === 0 ? 0 : 1);
