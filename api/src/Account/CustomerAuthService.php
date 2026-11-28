<?php

declare(strict_types=1);

namespace Bakery\Account;

use Bakery\Audit\AuditLog;
use Bakery\Auth\LoginThrottle;
use Bakery\Auth\StaffAuthService;
use Bakery\Http\ApiError;
use Bakery\Reservations\Customers;
use Bakery\Reservations\ReservationInput;
use Bakery\Support\Clock;
use Bakery\Support\Database;
use Bakery\Support\RateLimiter;
use Bakery\Support\Tokens;

/**
 * Customer sign-up, login, e-mail verification, forgotten and new password (WA-M01–M15).
 * Q4: the account is active at once; verification only marks the e-mail as confirmed.
 * Blocked or closed accounts (phase 4) cannot log in (same answer as a wrong password),
 * get no reset or verification mail and lose their sessions (CustomerSessionStore).
 */
final class CustomerAuthService
{
    public const VERIFY_TTL_HOURS = 24;
    public const RESET_TTL_MINUTES = 60;
    public const RESEND_AFTER_SECONDS = 60;
    public const MAILS_PER_HOUR = 5;
    public const REGISTER_PER_HOUR = 10;
    private const WRONG_CREDENTIALS = 'E-mail nebo heslo nesedí.';

    public function __construct(
        private readonly \PDO $pdo,
        private readonly Clock $clock,
        private readonly LoginThrottle $throttle,
        private readonly CustomerSessionStore $sessions,
        private readonly Customers $customers,
        private readonly CustomerAuthEmails $emails,
        private readonly AuditLog $audit,
        private readonly RateLimiter $rateLimiter,
    ) {}

    /**
     * POST /auth/register: name, e-mail, password, optional phone. Signs the new account in.
     *
     * @param array<string, mixed> $body
     * @return array{token: string, expiresAt: \DateTimeImmutable, accountId: int}
     */
    public function register(array $body, string $ip, string $userAgent): array
    {
        [$name, $email, $phone, $contactFields] = ReservationInput::contact([
            'name' => $body['name'] ?? null, 'email' => $body['email'] ?? null, 'phone' => $body['phone'] ?? null,
        ], true);
        $fields = [];
        foreach ($contactFields as $key => $message) {
            $fields[substr($key, strlen('customer.'))] = $message;
        }
        if (isset($fields['email']) && $email === null) {
            $fields['email'] = 'Vyplňte e-mail.';
        }
        $password = is_string($body['password'] ?? null) ? $body['password'] : '';
        $problem = $password === '' ? 'Vyplňte heslo.' : StaffAuthService::passwordProblem($password);
        if ($problem !== null) {
            $fields['password'] = $problem;
        }
        if ($fields !== []) {
            throw ApiError::validation($fields);
        }
        \assert($email !== null);
        $this->rateLimiter->hit('register:' . $ip, self::REGISTER_PER_HOUR, 3600);

        try {
            return Database::transaction($this->pdo, function () use ($name, $email, $phone, $password, $ip, $userAgent): array {
                if (Database::run($this->pdo, 'SELECT id FROM customer_accounts WHERE email = ?', [$email])->fetch() !== false) {
                    throw self::emailTaken();
                }
                $now = $this->clock->nowDb();
                // Q11: the account takes over the customer the shop already knows by this e-mail.
                $customerId = $this->customers->upsert($name, $email, $phone, $now);
                Database::run($this->pdo, 'INSERT INTO customer_accounts (customer_id, email, password_hash, last_login_at, created_at) VALUES (?, ?, ?, ?, ?)', [
                    $customerId, $email, password_hash($password, PASSWORD_ARGON2ID), $now, $now,
                ]);
                $accountId = (int) $this->pdo->lastInsertId();
                $this->sendVerification($accountId, $email, $name, true);
                $this->audit->record(null, 'customer.register', 'customer_account', $accountId, null, null, $ip);

                return $this->sessions->create($accountId, $ip, $userAgent) + ['accountId' => $accountId];
            });
        } catch (\PDOException $e) {
            // Two sign-ups with one e-mail at the same time: the unique index decides.
            if ((int) ($e->errorInfo[1] ?? 0) === 1062) {
                throw self::emailTaken();
            }
            throw $e;
        }
    }

    /** @return array{token: string, expiresAt: \DateTimeImmutable, accountId: int} */
    public function login(string $email, string $password, string $ip, string $userAgent): array
    {
        $email = StaffAuthService::normalizeEmail($email);
        $fields = [];
        if ($email === '') {
            $fields['email'] = 'Vyplňte e-mail.';
        } elseif (filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
            $fields['email'] = 'Zadejte e-mail ve tvaru jmeno@domena.cz.';
        }
        if ($password === '') {
            $fields['password'] = 'Vyplňte heslo.';
        }
        if ($fields !== []) {
            throw ApiError::validation($fields);
        }

        $until = $this->throttle->lockedUntil($email);
        if ($until !== null) {
            throw $this->lockedError($until);
        }
        if ($this->throttle->ipThrottled($ip)) {
            throw new ApiError(429, 'too_many_attempts', 'Příliš mnoho pokusů o přihlášení. Zkuste to znovu za 15 minut.', [], [], ['Retry-After' => (string) $this->throttle->lockSeconds()]);
        }

        $account = Database::run($this->pdo, 'SELECT id, password_hash, blocked_at, closed_at FROM customer_accounts WHERE email = ?', [$email])->fetch();
        // Verify against a dummy hash for unknown e-mails, so timing does not reveal accounts.
        $hash = is_array($account) && is_string($account['password_hash']) ? $account['password_hash'] : self::dummyHash();
        $ok = password_verify(mb_substr($password, 0, StaffAuthService::MAX_PASSWORD), $hash)
            && is_array($account) && $account['blocked_at'] === null && $account['closed_at'] === null;

        if (!$ok) {
            $this->throttle->record($email, $ip, false);
            $until = $this->throttle->lockedUntil($email);
            if ($until !== null) {
                throw $this->lockedError($until);
            }
            throw new ApiError(401, 'invalid_credentials', self::WRONG_CREDENTIALS, [], ['attemptsLeft' => $this->throttle->attemptsLeft($email)]);
        }
        $accountId = (int) $account['id'];
        if (password_needs_rehash($hash, PASSWORD_ARGON2ID)) {
            Database::run($this->pdo, 'UPDATE customer_accounts SET password_hash = ? WHERE id = ?', [password_hash($password, PASSWORD_ARGON2ID), $accountId]);
        }

        return Database::transaction($this->pdo, function () use ($accountId, $email, $ip, $userAgent): array {
            $this->throttle->record($email, $ip, true);
            Database::run($this->pdo, 'UPDATE customer_accounts SET last_login_at = ? WHERE id = ?', [$this->clock->nowDb(), $accountId]);

            return $this->sessions->create($accountId, $ip, $userAgent) + ['accountId' => $accountId];
        });
    }

    public function logout(CustomerSession $session): void
    {
        $this->sessions->revoke($session->sessionId);
    }

    /**
     * POST /auth/verify-email. Single use, 24 hours; a second click on a used link of a
     * verified e-mail answers alreadyVerified instead of an error.
     *
     * @return array{verified: true, alreadyVerified: bool}
     */
    public function verifyEmail(string $token): array
    {
        if ($token === '' || strlen($token) > 100) {
            throw self::verifyInvalid();
        }

        return Database::transaction($this->pdo, function () use ($token): array {
            $row = Database::run($this->pdo, 'SELECT v.id, v.account_id, v.email, v.expires_at, v.used_at, a.email AS account_email, a.email_verified_at
                FROM email_verifications v JOIN customer_accounts a ON a.id = v.account_id AND a.closed_at IS NULL
                WHERE v.token_hash = ? FOR UPDATE', [Tokens::hash($token)])->fetch();
            if (!is_array($row) || $row['email'] !== $row['account_email']) {
                throw self::verifyInvalid();
            }
            if ($row['used_at'] !== null) {
                if ($row['email_verified_at'] !== null) {
                    return ['verified' => true, 'alreadyVerified' => true];
                }
                throw self::verifyInvalid();
            }
            $now = $this->clock->nowDb();
            if ((string) $row['expires_at'] <= $now) {
                throw new ApiError(410, 'verify_link_expired', 'Odkaz pro ověření vypršel. Pošleme vám nový.');
            }
            Database::run($this->pdo, 'UPDATE email_verifications SET used_at = ? WHERE id = ?', [$now, $row['id']]);
            $already = $row['email_verified_at'] !== null;
            if (!$already) {
                Database::run($this->pdo, 'UPDATE customer_accounts SET email_verified_at = ?, updated_at = ? WHERE id = ?', [$now, $now, $row['account_id']]);
            }

            return ['verified' => true, 'alreadyVerified' => $already];
        });
    }

    /**
     * POST /auth/resend-verification: for the signed-in account, or by e-mail (expired link
     * page). Always succeeds for the caller; sends nothing within 60 s of the last link,
     * after 5 links an hour, for verified, unknown, blocked or closed accounts.
     */
    public function resendVerification(?CustomerSession $session, string $email, string $ip): void
    {
        $this->rateLimiter->hit('verify-resend:' . $ip, 10, 600);
        if ($session !== null) {
            $account = $this->activeAccount('a.id = ?', [$session->accountId]);
        } else {
            $email = self::validEmail($email);
            $account = $this->activeAccount('a.email = ?', [$email]);
        }
        if ($account === null || $account['email_verified_at'] !== null || !$this->mayMail('email_verifications', 'account_id = ?', [(int) $account['id']])) {
            return;
        }
        Database::transaction($this->pdo, function () use ($account): void {
            $this->sendVerification((int) $account['id'], (string) $account['email'], (string) $account['name'], false);
        });
    }

    /** POST /auth/forgot-password: always "odkaz odeslán"; a link only for an active account. */
    public function forgotPassword(string $email, string $ip): void
    {
        $email = self::validEmail($email);
        $this->rateLimiter->hit('forgot:' . $ip, 10, 600);
        $account = $this->activeAccount('a.email = ?', [$email]);
        if ($account === null) {
            return;
        }
        $accountId = (int) $account['id'];
        if (!$this->mayMail('password_resets', 'purpose = \'customer\' AND subject_id = ?', [$accountId])) {
            return;
        }
        $token = Tokens::random();
        $now = $this->clock->now();
        Database::transaction($this->pdo, function () use ($accountId, $account, $token, $now, $ip): void {
            // Only the newest link works.
            Database::run($this->pdo, 'UPDATE password_resets SET used_at = ? WHERE purpose = \'customer\' AND subject_id = ? AND used_at IS NULL', [
                $now->format(Clock::DB_FORMAT), $accountId,
            ]);
            Database::run($this->pdo, 'INSERT INTO password_resets (purpose, subject_id, token_hash, requested_ip, created_at, expires_at)
                VALUES (\'customer\', ?, ?, ?, ?, ?)', [
                $accountId, Tokens::hash($token), $ip, $now->format(Clock::DB_FORMAT),
                $now->modify('+' . self::RESET_TTL_MINUTES . ' minutes')->format(Clock::DB_FORMAT),
            ]);
            $this->emails->passwordReset((string) $account['email'], (string) $account['name'], $token);
            $this->audit->record(null, 'customer.password_reset_requested', 'customer_account', $accountId, null, null, $ip);
        });
    }

    /**
     * POST /auth/reset-password: new password, every device signed out, this one signed in.
     * The link came to the account's e-mail, so it also counts as verifying it.
     *
     * @return array{token: string, expiresAt: \DateTimeImmutable, accountId: int}
     */
    public function resetPassword(string $token, string $password, string $ip, string $userAgent): array
    {
        $problem = StaffAuthService::passwordProblem($password);
        if ($problem !== null) {
            throw ApiError::validation(['password' => $problem]);
        }

        return Database::transaction($this->pdo, function () use ($token, $password, $ip, $userAgent): array {
            $now = $this->clock->nowDb();
            $reset = Database::run($this->pdo, 'SELECT r.id, r.subject_id FROM password_resets r
                JOIN customer_accounts a ON a.id = r.subject_id AND a.blocked_at IS NULL AND a.closed_at IS NULL
                WHERE r.token_hash = ? AND r.purpose = \'customer\' AND r.used_at IS NULL AND r.expires_at > ? FOR UPDATE', [Tokens::hash($token), $now])->fetch();
            if (!is_array($reset)) {
                throw new ApiError(410, 'reset_link_invalid', 'Odkaz pro nastavení hesla vypršel nebo už byl použit. Požádejte o nový.');
            }
            $accountId = (int) $reset['subject_id'];
            Database::run($this->pdo, 'UPDATE password_resets SET used_at = ? WHERE id = ?', [$now, $reset['id']]);
            Database::run($this->pdo, 'UPDATE customer_accounts SET password_hash = ?, email_verified_at = COALESCE(email_verified_at, ?), updated_at = ? WHERE id = ?', [
                password_hash($password, PASSWORD_ARGON2ID), $now, $now, $accountId,
            ]);
            $this->sessions->revokeAllFor($accountId);
            $this->audit->record(null, 'customer.password_reset', 'customer_account', $accountId, null, null, $ip);

            return $this->sessions->create($accountId, $ip, $userAgent) + ['accountId' => $accountId];
        });
    }

    /** True when $email belongs to a blocked or closed account (refuse its reservations). */
    public function emailRefused(?string $email): bool
    {
        if ($email === null) {
            return false;
        }

        return Database::run($this->pdo, 'SELECT 1 FROM customer_accounts WHERE email = ? AND (blocked_at IS NOT NULL OR closed_at IS NOT NULL)', [
            StaffAuthService::normalizeEmail($email),
        ])->fetch() !== false;
    }

    private function sendVerification(int $accountId, string $email, string $name, bool $welcome): void
    {
        $token = Tokens::random();
        $now = $this->clock->now();
        Database::run($this->pdo, 'INSERT INTO email_verifications (account_id, email, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)', [
            $accountId, $email, Tokens::hash($token), $now->format(Clock::DB_FORMAT),
            $now->modify('+' . self::VERIFY_TTL_HOURS . ' hours')->format(Clock::DB_FORMAT),
        ]);
        $this->emails->verification($email, $name, $token, $welcome);
    }

    /**
     * Active account (not blocked or closed) with the customer's name.
     *
     * @param list<mixed> $params
     * @return array<string, mixed>|null
     */
    private function activeAccount(string $where, array $params): ?array
    {
        $row = Database::run($this->pdo, 'SELECT a.id, a.email, a.email_verified_at, c.name FROM customer_accounts a
            JOIN customers c ON c.id = a.customer_id
            WHERE ' . $where . ' AND a.blocked_at IS NULL AND a.closed_at IS NULL', $params)->fetch();

        return is_array($row) ? $row : null;
    }

    /**
     * "Poslat znovu" after 60 s, at most 5 links an hour.
     *
     * @param list<mixed> $params
     */
    private function mayMail(string $table, string $where, array $params): bool
    {
        $now = $this->clock->now();
        $row = Database::run($this->pdo, "SELECT COUNT(*) AS n, MAX(created_at) AS last FROM {$table} WHERE {$where} AND created_at > ?", [
            ...$params, $now->modify('-1 hour')->format(Clock::DB_FORMAT),
        ])->fetch();
        if (!is_array($row) || (int) $row['n'] === 0) {
            return true;
        }
        $last = new \DateTimeImmutable((string) $row['last'], new \DateTimeZone('UTC'));

        return (int) $row['n'] < self::MAILS_PER_HOUR && $now->getTimestamp() - $last->getTimestamp() >= self::RESEND_AFTER_SECONDS;
    }

    private static function validEmail(string $email): string
    {
        $email = StaffAuthService::normalizeEmail($email);
        if ($email === '') {
            throw ApiError::validation(['email' => 'Vyplňte e-mail.']);
        }
        if (filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
            throw ApiError::validation(['email' => 'Zadejte e-mail ve tvaru jmeno@domena.cz.']);
        }

        return $email;
    }

    private function lockedError(\DateTimeImmutable $until): ApiError
    {
        $seconds = max(1, $until->getTimestamp() - $this->clock->now()->getTimestamp());
        $minutes = (int) ceil($seconds / 60);

        return new ApiError(
            429,
            'login_locked',
            "Po 5 chybných pokusech je přihlášení na 15 minut zablokované. Zkuste to znovu za {$minutes} min, nebo si nastavte nové heslo.",
            [],
            ['retryAfter' => $seconds, 'lockedUntil' => $until->format(DATE_ATOM)],
            ['Retry-After' => (string) $seconds],
        );
    }

    private static function emailTaken(): ApiError
    {
        return new ApiError(409, 'email_taken', 'Tento e-mail už má účet. Přihlaste se, nebo si nastavte nové heslo.', [
            'email' => 'Tento e-mail už má účet. Přihlaste se, nebo si nastavte nové heslo.',
        ]);
    }

    private static function verifyInvalid(): ApiError
    {
        return new ApiError(404, 'verify_link_invalid', 'Odkaz pro ověření není platný. Zkontrolujte, že jste ho zkopírovali celý.');
    }

    private static function dummyHash(): string
    {
        static $hash = null;

        return $hash ??= password_hash(Tokens::random(), PASSWORD_ARGON2ID);
    }
}
