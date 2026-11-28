<?php

declare(strict_types=1);

namespace Bakery\Auth;

use Bakery\Audit\AuditLog;
use Bakery\Http\ApiError;
use Bakery\Mail\EmailLayout;
use Bakery\Mail\EmailMessage;
use Bakery\Mail\Outbox;
use Bakery\Support\Clock;
use Bakery\Support\Database;
use Bakery\Support\Settings;
use Bakery\Support\Tokens;

/** Staff login, forgotten password and password reset (A01, U08, A02). */
final class StaffAuthService
{
    public const RESET_TTL_MINUTES = 30;
    public const RESETS_PER_HOUR = 3;
    public const MIN_PASSWORD = 8;
    public const MAX_PASSWORD = 200;
    private const WRONG_CREDENTIALS = 'E-mail nebo heslo nesedí.';

    public function __construct(
        private readonly \PDO $pdo,
        private readonly Clock $clock,
        private readonly LoginThrottle $throttle,
        private readonly SessionStore $sessions,
        private readonly AuditLog $audit,
        private readonly Outbox $outbox,
        private readonly Settings $settings,
        private readonly string $adminUrl,
    ) {}

    public static function normalizeEmail(string $email): string
    {
        return mb_strtolower(trim($email));
    }

    /** @return array{token: string, expiresAt: \DateTimeImmutable, userId: int} */
    public function login(string $email, string $password, bool $remember, string $csrf, string $ip, string $userAgent): array
    {
        $email = self::normalizeEmail($email);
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

        $this->assertNotLocked($email, $ip);

        $stmt = $this->pdo->prepare('SELECT id, password_hash, status FROM staff_users WHERE email = ?');
        $stmt->execute([$email]);
        $user = $stmt->fetch();
        // Verify against a dummy hash for unknown e-mails, so timing does not reveal accounts.
        $hash = is_array($user) && is_string($user['password_hash']) ? $user['password_hash'] : self::dummyHash();
        $ok = password_verify(mb_substr($password, 0, self::MAX_PASSWORD), $hash) && is_array($user) && $user['status'] === 'active';

        if (!$ok) {
            $this->throttle->record($email, $ip, false);
            $until = $this->throttle->lockedUntil($email);
            if ($until !== null) {
                throw $this->lockedError($until);
            }
            $left = $this->throttle->attemptsLeft($email);
            throw new ApiError(401, 'invalid_credentials', self::WRONG_CREDENTIALS, [], ['attemptsLeft' => $left]);
        }

        $userId = (int) $user['id'];
        if (password_needs_rehash($hash, PASSWORD_ARGON2ID)) {
            $this->pdo->prepare('UPDATE staff_users SET password_hash = ? WHERE id = ?')
                ->execute([password_hash($password, PASSWORD_ARGON2ID), $userId]);
        }

        return Database::transaction($this->pdo, function () use ($userId, $email, $remember, $csrf, $ip, $userAgent): array {
            $this->throttle->record($email, $ip, true);
            $session = $this->sessions->create($userId, $remember, $csrf, $ip, $userAgent);
            $this->pdo->prepare('UPDATE staff_users SET last_login_at = ? WHERE id = ?')->execute([$this->clock->nowDb(), $userId]);
            $this->audit->record($userId, 'staff.login', 'staff_user', $userId, null, ['remember' => $remember], $ip);

            return $session + ['userId' => $userId];
        });
    }

    public function logout(StaffSession $session, string $ip): void
    {
        Database::transaction($this->pdo, function () use ($session, $ip): void {
            $this->sessions->revoke($session->sessionId);
            $this->audit->record($session->userId, 'staff.logout', 'staff_user', $session->userId, null, null, $ip);
        });
    }

    /** Always succeeds for the caller; sends a link only to an active staff account (no account probing). */
    public function forgotPassword(string $email, string $ip): void
    {
        $email = self::normalizeEmail($email);
        if ($email === '') {
            throw ApiError::validation(['email' => 'Vyplňte e-mail.']);
        }
        if (filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
            throw ApiError::validation(['email' => 'Zadejte e-mail ve tvaru jmeno@domena.cz.']);
        }
        $stmt = $this->pdo->prepare('SELECT id, name, email FROM staff_users WHERE email = ? AND status = \'active\'');
        $stmt->execute([$email]);
        $user = $stmt->fetch();
        if (!is_array($user)) {
            return;
        }
        $userId = (int) $user['id'];
        $now = $this->clock->now();

        $recent = $this->pdo->prepare('SELECT COUNT(*) FROM password_resets WHERE purpose = \'staff\' AND subject_id = ? AND created_at > ?');
        $recent->execute([$userId, $now->modify('-1 hour')->format(Clock::DB_FORMAT)]);
        if ((int) $recent->fetchColumn() >= self::RESETS_PER_HOUR) {
            return;
        }

        $token = Tokens::random();
        Database::transaction($this->pdo, function () use ($userId, $user, $token, $now, $ip): void {
            // Only the newest link works.
            $this->pdo->prepare('UPDATE password_resets SET used_at = ? WHERE purpose = \'staff\' AND subject_id = ? AND used_at IS NULL')
                ->execute([$now->format(Clock::DB_FORMAT), $userId]);
            $this->pdo->prepare('INSERT INTO password_resets (purpose, subject_id, token_hash, requested_ip, created_at, expires_at)
                VALUES (\'staff\', ?, ?, ?, ?, ?)')->execute([
                $userId, Tokens::hash($token), $ip, $now->format(Clock::DB_FORMAT),
                $now->modify('+' . self::RESET_TTL_MINUTES . ' minutes')->format(Clock::DB_FORMAT),
            ]);
            $this->outbox->enqueue($this->resetEmail((string) $user['email'], (string) $user['name'], $token));
            $this->audit->record($userId, 'staff.password_reset_requested', 'staff_user', $userId, null, null, $ip);
        });
    }

    /** Rule from WA-D13 / admin reset: at least 8 characters, a letter and a digit. */
    public static function passwordProblem(string $password): ?string
    {
        $length = mb_strlen($password);
        if ($length < self::MIN_PASSWORD || preg_match('/\\p{L}/u', $password) !== 1 || preg_match('/\\d/', $password) !== 1) {
            return 'Heslo musí mít aspoň 8 znaků, písmeno a číslici.';
        }
        if ($length > self::MAX_PASSWORD) {
            return 'Heslo může mít nejvýše ' . self::MAX_PASSWORD . ' znaků.';
        }

        return null;
    }

    /**
     * Sets the new password, signs out every other device and signs this one in
     * ("Po uložení vás přihlásíme a na ostatních zařízeních odhlásíme").
     *
     * @return array{token: string, expiresAt: \DateTimeImmutable, userId: int}
     */
    public function resetPassword(string $token, string $password, string $csrf, string $ip, string $userAgent): array
    {
        $problem = self::passwordProblem($password);
        if ($problem !== null) {
            throw ApiError::validation(['password' => $problem]);
        }

        return Database::transaction($this->pdo, function () use ($token, $password, $csrf, $ip, $userAgent): array {
            $now = $this->clock->nowDb();
            $stmt = $this->pdo->prepare('SELECT id, subject_id FROM password_resets
                WHERE token_hash = ? AND purpose = \'staff\' AND used_at IS NULL AND expires_at > ? FOR UPDATE');
            $stmt->execute([Tokens::hash($token), $now]);
            $reset = $stmt->fetch();
            if (!is_array($reset)) {
                throw new ApiError(410, 'reset_link_invalid', 'Odkaz pro nastavení hesla vypršel nebo už byl použit. Požádejte o nový.');
            }
            $userId = (int) $reset['subject_id'];
            $this->pdo->prepare('UPDATE password_resets SET used_at = ? WHERE id = ?')->execute([$now, $reset['id']]);
            $this->pdo->prepare('UPDATE staff_users SET password_hash = ?, updated_at = ? WHERE id = ? AND status = \'active\'')
                ->execute([password_hash($password, PASSWORD_ARGON2ID), $now, $userId]);
            // A new password signs out every device.
            $this->sessions->revokeAllFor($userId);
            $this->audit->record($userId, 'staff.password_reset', 'staff_user', $userId, null, null, $ip);

            return $this->sessions->create($userId, false, $csrf, $ip, $userAgent) + ['userId' => $userId];
        });
    }

    private function assertNotLocked(string $email, string $ip): void
    {
        $until = $this->throttle->lockedUntil($email);
        if ($until !== null) {
            throw $this->lockedError($until);
        }
        if ($this->throttle->ipThrottled($ip)) {
            throw new ApiError(429, 'too_many_attempts', 'Příliš mnoho pokusů o přihlášení. Zkuste to znovu za 10 minut.', [], [], ['Retry-After' => (string) LoginThrottle::LOCK_SECONDS]);
        }
    }

    private function lockedError(\DateTimeImmutable $until): ApiError
    {
        $seconds = max(1, $until->getTimestamp() - $this->clock->now()->getTimestamp());
        $minutes = (int) ceil($seconds / 60);

        return new ApiError(
            429,
            'login_locked',
            "Po 5 chybných pokusech je přihlášení na 10 minut zablokované. Zkuste to znovu za {$minutes} min, nebo si nastavte nové heslo.",
            [],
            ['retryAfter' => $seconds, 'lockedUntil' => $until->format(DATE_ATOM)],
            ['Retry-After' => (string) $seconds],
        );
    }

    private function resetEmail(string $email, string $name, string $token): EmailMessage
    {
        $url = rtrim($this->adminUrl, '/') . '/nove-heslo#token=' . rawurlencode($token);
        $layout = new EmailLayout($this->settings->emailShop());
        $subject = 'Nové heslo do administrace';
        $rendered = $layout->render(
            $subject,
            'Odkaz platí 30 minut a jde použít jen jednou.',
            'Nastavte si nové heslo',
            [
                'Dobrý den, ' . $name . ',',
                'někdo (nejspíš vy) požádal o nové heslo do administrace ' . $this->settings->shopNameForms()['genitive'] . '. Heslo nastavíte tlačítkem níže.',
            ],
            ['label' => 'Nastavit nové heslo', 'url' => $url],
            'Odkaz platí 30 minut a jde použít jen jednou. Pokud jste o nové heslo nežádali, e-mail ignorujte, vaše heslo zůstává beze změny.',
        );

        return new EmailMessage('staff_password_reset', $email, $name, $subject, $rendered['html'], $rendered['text']);
    }

    private static function dummyHash(): string
    {
        static $hash = null;

        return $hash ??= password_hash(Tokens::random(), PASSWORD_ARGON2ID);
    }
}
