<?php

declare(strict_types=1);

/**
 * Contact form of the Preloaf website (POST /api/contact.php, JSON).
 *
 * Every accepted message is appended to <storage>/messages-YYYY-MM.jsonl first (nothing gets lost when
 * the host's mail() fails), then mailed to `to` when an address is configured.
 * Answers: 200 {ok}, 422 {errors: {field: code}}, 405, 403 (foreign Origin), 413, 415, 429 (5 per hour
 * per IP), 500 (message could not be stored).
 */
final class ContactForm
{
    public const LIMITS = ['name' => 100, 'email' => 254, 'bakery' => 120, 'message' => 5000];

    /** @var callable(string, string, string, string): bool */
    private $mailer;

    /**
     * @param array{to?: string, from?: string, storage: string, rate_limit?: int} $config
     * @param null|callable(string, string, string, string): bool $mailer defaults to mail()
     * @param null|callable(): int $clock defaults to time()
     */
    public function __construct(private array $config, ?callable $mailer = null, private $clock = null)
    {
        $this->mailer = $mailer ?? static fn (string $to, string $subject, string $body, string $headers): bool => mail($to, $subject, $body, $headers);
    }

    /**
     * @return array{0: int, 1: array<string, mixed>}
     */
    public function handle(string $method, string $contentType, string $body, string $ip, ?string $origin, string $host): array
    {
        if ($method !== 'POST') {
            return [405, ['error' => 'method_not_allowed']];
        }
        if ($origin !== null && $origin !== '' && strtolower((string) parse_url($origin, PHP_URL_HOST) . $this->port($origin)) !== strtolower($host)) {
            return [403, ['error' => 'origin']];
        }
        if (!str_starts_with(strtolower(trim($contentType)), 'application/json')) {
            return [415, ['error' => 'json_required']];
        }
        if (strlen($body) > 20000) {
            return [413, ['error' => 'too_large']];
        }
        $data = json_decode($body, true);
        if (!is_array($data)) {
            return [422, ['errors' => ['form' => 'invalid']]];
        }

        // Honeypot: people never see the field «web», bots fill it in. Answer as if it was sent.
        if (is_string($data['web'] ?? null) && trim($data['web']) !== '') {
            return [200, ['ok' => true]];
        }

        [$values, $errors] = self::validate($data);
        if ($errors !== []) {
            return [422, ['errors' => $errors]];
        }
        if (!$this->allow($ip)) {
            return [429, ['error' => 'rate_limited']];
        }

        $now = $this->now();
        $record = ['at' => gmdate('c', $now), 'ip' => hash('sha256', $ip)] + $values;
        if (!$this->store($record, $now)) {
            error_log('Preloaf contact: message could not be stored in ' . $this->config['storage']);

            return [500, ['error' => 'not_stored']];
        }
        $to = trim($this->config['to'] ?? '');
        if ($to !== '' && !$this->send($to, $values, $host)) {
            // Stored already, so the visitor's message is safe; the owner finds it in the storage folder.
            error_log('Preloaf contact: mail() to ' . $to . ' failed; message kept in storage');
        }

        return [200, ['ok' => true]];
    }

    /**
     * Same rules as the form in the browser (src/pages/contactForm.ts).
     *
     * @param array<mixed> $data
     *
     * @return array{0: array{name: string, email: string, bakery: string, message: string}, 1: array<string, string>}
     */
    public static function validate(array $data): array
    {
        $text = static fn (string $key): string => is_string($data[$key] ?? null) ? trim(str_replace("\r\n", "\n", $data[$key])) : '';
        $values = ['name' => $text('name'), 'email' => $text('email'), 'bakery' => $text('bakery'), 'message' => $text('message')];
        $errors = [];
        foreach (['name', 'email', 'message'] as $required) {
            if ($values[$required] === '') {
                $errors[$required] = 'required';
            }
        }
        if (!isset($errors['email']) && (filter_var($values['email'], FILTER_VALIDATE_EMAIL) === false || !preg_match('/@[^@]+\.[^@.]+$/', $values['email']))) {
            $errors['email'] = 'email';
        }
        foreach (self::LIMITS as $key => $max) {
            if (!isset($errors[$key]) && mb_strlen($values[$key]) > $max) {
                $errors[$key] = 'too_long';
            }
        }
        if (preg_match('/[\r\n]/', $values['name'] . $values['bakery'])) {
            $errors[isset($errors['name']) ? 'bakery' : 'name'] = 'invalid';
        }
        if (($data['consent'] ?? null) !== true) {
            $errors['consent'] = 'required';
        }

        return [$values, $errors];
    }

    private function now(): int
    {
        return $this->clock !== null ? ($this->clock)() : time();
    }

    private function port(string $origin): string
    {
        $port = parse_url($origin, PHP_URL_PORT);

        return is_int($port) ? ':' . $port : '';
    }

    private function dir(string $sub = ''): ?string
    {
        $dir = rtrim($this->config['storage'], '/') . ($sub !== '' ? '/' . $sub : '');
        if (!is_dir($dir) && !@mkdir($dir, 0700, true) && !is_dir($dir)) {
            return null;
        }

        return $dir;
    }

    /** At most `rate_limit` messages per IP and hour (file per hashed IP). */
    private function allow(string $ip): bool
    {
        $dir = $this->dir('rate');
        if ($dir === null) {
            return true;
        }
        $limit = $this->config['rate_limit'] ?? 5;
        $file = $dir . '/' . hash('sha256', $ip) . '.json';
        $handle = @fopen($file, 'c+');
        if ($handle === false) {
            return true;
        }
        flock($handle, LOCK_EX);
        $now = $this->now();
        $times = json_decode((string) stream_get_contents($handle), true);
        $times = array_values(array_filter(is_array($times) ? $times : [], static fn ($t): bool => is_int($t) && $t > $now - 3600));
        $ok = count($times) < $limit;
        if ($ok) {
            $times[] = $now;
            ftruncate($handle, 0);
            rewind($handle);
            fwrite($handle, (string) json_encode($times));
        }
        flock($handle, LOCK_UN);
        fclose($handle);

        return $ok;
    }

    /** @param array<string, string> $record */
    private function store(array $record, int $now): bool
    {
        $dir = $this->dir();
        if ($dir === null) {
            return false;
        }
        $line = json_encode($record, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n";

        return @file_put_contents($dir . '/messages-' . gmdate('Y-m', $now) . '.jsonl', $line, FILE_APPEND | LOCK_EX) === strlen($line);
    }

    /** @param array{name: string, email: string, bakery: string, message: string} $v */
    private function send(string $to, array $v, string $host): bool
    {
        $from = trim($this->config['from'] ?? '');
        if ($from === '') {
            $from = 'web@' . preg_replace('/:\d+$/', '', strtolower($host));
        }
        $subject = '=?UTF-8?B?' . base64_encode('Preloaf – zpráva z webu od ' . $v['name']) . '?=';
        $body = "Jméno: {$v['name']}\nE-mail: {$v['email']}\nPekárna: " . ($v['bakery'] !== '' ? $v['bakery'] : '–') . "\n\n{$v['message']}\n";
        $headers = implode("\r\n", [
            'From: Preloaf web <' . $from . '>',
            'Reply-To: ' . $v['email'],
            'MIME-Version: 1.0',
            'Content-Type: text/plain; charset=UTF-8',
            'Content-Transfer-Encoding: 8bit',
        ]);

        return ($this->mailer)($to, $subject, $body, $headers);
    }
}
