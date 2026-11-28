<?php

declare(strict_types=1);

namespace Bakery\Team;

use Bakery\Audit\AuditLog;
use Bakery\Auth\Permissions;
use Bakery\Auth\SessionStore;
use Bakery\Auth\StaffAuthService;
use Bakery\Auth\StaffSession;
use Bakery\Http\ApiError;
use Bakery\Mail\EmailLayout;
use Bakery\Mail\EmailMessage;
use Bakery\Mail\Outbox;
use Bakery\Reservations\ReservationRepository;
use Bakery\Support\Clock;
use Bakery\Support\Database;
use Bakery\Support\RateLimiter;
use Bakery\Support\Settings;
use Bakery\Support\Tokens;

/**
 * Uživatelé (U01, U02, U04, U05) and Role a oprávnění (U03): invitations by e-mail
 * (link valid 7 days), accept-invite, block/unblock, role change, resend.
 * An invited person is a staff_users row with status "invited" and no password.
 */
final class TeamService
{
    public const INVITE_DAYS = 7;
    public const RESENDS_PER_HOUR = 5;
    private const OWNER = 'majitel';
    /** The shared workshop tablet is set up by PIN (WorkshopService), never invited by e-mail. */
    private const NOT_INVITABLE = ['dilna'];

    public function __construct(
        private readonly \PDO $pdo,
        private readonly Clock $clock,
        private readonly SessionStore $sessions,
        private readonly Outbox $outbox,
        private readonly Settings $settings,
        private readonly AuditLog $audit,
        private readonly RateLimiter $rateLimiter,
        private readonly string $adminUrl,
    ) {}

    /** @return array<string, mixed> */
    public function users(StaffSession $me): array
    {
        $rows = Database::all($this->pdo, 'SELECT u.id, u.email, u.name, u.status, u.last_login_at, u.blocked_at, u.created_at,
                r.slug AS role_slug, r.name AS role_name,
                i.created_at AS invited_at, i.expires_at AS invite_expires_at
            FROM staff_users u
            JOIN roles r ON r.id = u.role_id
            LEFT JOIN staff_invitations i ON i.id = (
                SELECT MAX(i2.id) FROM staff_invitations i2 WHERE i2.staff_user_id = u.id AND i2.accepted_at IS NULL AND i2.revoked_at IS NULL)
            ORDER BY FIELD(u.status, \'active\', \'invited\', \'blocked\'), r.sort, u.name');
        $now = $this->clock->now();
        $users = array_map(fn(array $r): array => [
            'id' => (int) $r['id'],
            'name' => $r['name'],
            'email' => $r['email'],
            'role' => ['slug' => $r['role_slug'], 'name' => $r['role_name']],
            'status' => $r['status'],
            'lastLoginAt' => self::iso($r['last_login_at']),
            'blockedAt' => self::iso($r['blocked_at']),
            'createdAt' => self::iso($r['created_at']),
            'invitation' => $r['status'] === 'invited' && $r['invited_at'] !== null ? [
                'sentAt' => self::iso($r['invited_at']),
                'expiresAt' => self::iso($r['invite_expires_at']),
                'expired' => new \DateTimeImmutable((string) $r['invite_expires_at'], new \DateTimeZone('UTC')) <= $now,
            ] : null,
            'isSelf' => (int) $r['id'] === $me->userId,
        ], $rows);
        $counts = ['active' => 0, 'invited' => 0, 'blocked' => 0];
        foreach ($users as $u) {
            $counts[(string) $u['status']]++;
        }

        return ['users' => $users, 'counts' => $counts];
    }

    /** @return list<array<string, mixed>> */
    public function roles(): array
    {
        $members = [];
        foreach (Database::all($this->pdo, 'SELECT role_id, COUNT(*) AS n FROM staff_users WHERE status <> \'blocked\' GROUP BY role_id') as $r) {
            $members[(int) $r['role_id']] = (int) $r['n'];
        }
        $roles = [];
        foreach (Database::all($this->pdo, 'SELECT id, slug, name, locked FROM roles ORDER BY sort') as $r) {
            $perms = array_map('strval', Database::run($this->pdo, 'SELECT permission FROM role_permissions WHERE role_id = ?', [$r['id']])->fetchAll(\PDO::FETCH_COLUMN));
            $roles[] = [
                'slug' => $r['slug'],
                'name' => $r['name'],
                'locked' => (bool) $r['locked'],
                'invitable' => !in_array($r['slug'], self::NOT_INVITABLE, true),
                'members' => $members[(int) $r['id']] ?? 0,
                'permissions' => array_values(array_filter(Permissions::ALL, static fn(string $p): bool => in_array($p, $perms, true))),
            ];
        }

        return $roles;
    }

    /** @return list<array{key: string, label: string}> */
    public static function permissionLabels(): array
    {
        return array_map(static fn(string $p): array => ['key' => $p, 'label' => Permissions::LABELS[$p]], Permissions::ALL);
    }

    /**
     * POST /admin/users: invite by e-mail. An e-mail that already has an account → 409
     * user_exists with its id (the admin opens that user instead).
     *
     * @param array<string, mixed> $body
     */
    public function invite(array $body, StaffSession $me, string $ip): int
    {
        $email = StaffAuthService::normalizeEmail(is_string($body['email'] ?? null) ? $body['email'] : '');
        $name = is_string($body['name'] ?? null) ? mb_substr(trim($body['name']), 0, 120) : '';
        $role = is_string($body['role'] ?? null) ? $body['role'] : '';
        $fields = [];
        if ($email === '') {
            $fields['email'] = 'Vyplňte e-mail.';
        } elseif (filter_var($email, FILTER_VALIDATE_EMAIL) === false || mb_strlen($email) > 190) {
            $fields['email'] = 'Zadejte e-mail ve tvaru jmeno@domena.cz.';
        }
        $roleId = $this->roleId($role);
        if ($roleId === null || in_array($role, self::NOT_INVITABLE, true)) {
            $fields['role'] = 'Vyberte roli.';
        }
        if ($fields !== []) {
            throw ApiError::validation($fields);
        }

        return Database::transaction($this->pdo, function () use ($email, $name, $role, $roleId, $me, $ip): int {
            $existing = Database::run($this->pdo, 'SELECT id FROM staff_users WHERE email = ? FOR UPDATE', [$email])->fetchColumn();
            if ($existing !== false) {
                throw new ApiError(409, 'user_exists', 'Uživatel s tímto e-mailem už existuje.', ['email' => 'Uživatel s tímto e-mailem už existuje.'], ['userId' => (int) $existing]);
            }
            $display = $name !== '' ? $name : (string) strstr($email, '@', true);
            Database::run($this->pdo, 'INSERT INTO staff_users (email, name, password_hash, role_id, status, created_at) VALUES (?, ?, NULL, ?, \'invited\', ?)', [
                $email, $display, $roleId, $this->clock->nowDb(),
            ]);
            $userId = (int) $this->pdo->lastInsertId();
            $this->sendInvitation($userId, $email, $display, $role, $me);
            $this->audit->record($me->userId, 'staff.invite', 'staff_user', $userId, null, ['role' => $role], $ip);

            return $userId;
        });
    }

    public function resendInvite(int $userId, StaffSession $me, string $ip): void
    {
        $this->rateLimiter->hit('invite:' . $userId, self::RESENDS_PER_HOUR, 3600);
        Database::transaction($this->pdo, function () use ($userId, $me, $ip): void {
            $user = $this->lockUser($userId);
            if ($user['status'] !== 'invited') {
                throw new ApiError(409, 'not_invited', 'Tento uživatel už pozvánku přijal nebo je zablokovaný.');
            }
            $this->sendInvitation($userId, (string) $user['email'], (string) $user['name'], (string) $user['role_slug'], $me);
            $this->audit->record($me->userId, 'staff.invite_resent', 'staff_user', $userId, null, null, $ip);
        });
    }

    /**
     * PATCH /admin/users/{id} {role?, blocked?}. Nobody changes or blocks themselves, and the
     * last active owner can't be demoted or blocked. Blocking signs the user out at once.
     *
     * @param array<string, mixed> $body
     */
    public function update(int $userId, array $body, StaffSession $me, string $ip): void
    {
        $role = array_key_exists('role', $body) ? $body['role'] : null;
        $blocked = array_key_exists('blocked', $body) ? $body['blocked'] : null;
        if ($role === null && $blocked === null) {
            throw ApiError::validation(['role' => 'Pošlete roli nebo blokaci.']);
        }
        if ($blocked !== null && !is_bool($blocked)) {
            throw ApiError::validation(['blocked' => 'Blokace je true nebo false.']);
        }
        $roleId = null;
        if ($role !== null) {
            $roleId = is_string($role) ? $this->roleId($role) : null;
            if ($roleId === null || in_array($role, self::NOT_INVITABLE, true)) {
                throw ApiError::validation(['role' => 'Vyberte roli.']);
            }
        }
        if ($userId === $me->userId) {
            throw new ApiError(409, 'self_change', 'Vlastní roli ani přístup změnit nemůžete. Požádejte jiného majitele.');
        }

        Database::transaction($this->pdo, function () use ($userId, $role, $roleId, $blocked, $me, $ip): void {
            $user = $this->lockUser($userId);
            if ($user['role_slug'] === 'dilna') {
                throw new ApiError(409, 'workshop_device', 'Účet dílny se nastavuje v části Dílna (PIN).');
            }
            $now = $this->clock->nowDb();
            $losesOwner = $user['role_slug'] === self::OWNER && $user['status'] === 'active'
                && (($role !== null && $role !== self::OWNER) || $blocked === true);
            if ($losesOwner && $this->activeOwners() <= 1) {
                throw new ApiError(409, 'last_owner', 'Administrace musí mít aspoň jednoho aktivního majitele.');
            }
            $before = ['role' => $user['role_slug'], 'status' => $user['status']];
            if ($roleId !== null && $role !== $user['role_slug']) {
                Database::run($this->pdo, 'UPDATE staff_users SET role_id = ?, updated_at = ? WHERE id = ?', [$roleId, $now, $userId]);
            }
            if ($blocked === true && $user['status'] !== 'blocked') {
                Database::run($this->pdo, 'UPDATE staff_users SET status = \'blocked\', blocked_at = ?, blocked_by = ?, updated_at = ? WHERE id = ?', [$now, $me->userId, $now, $userId]);
                Database::run($this->pdo, 'UPDATE staff_invitations SET revoked_at = ? WHERE staff_user_id = ? AND accepted_at IS NULL AND revoked_at IS NULL', [$now, $userId]);
                $this->sessions->revokeAllFor($userId);
            } elseif ($blocked === false && $user['status'] === 'blocked') {
                // Someone who never accepted the invitation goes back to "invited" (resend gives a new link).
                $status = $user['password_hash'] === null ? 'invited' : 'active';
                Database::run($this->pdo, 'UPDATE staff_users SET status = ?, blocked_at = NULL, blocked_by = NULL, updated_at = ? WHERE id = ?', [$status, $now, $userId]);
            }
            $after = Database::run($this->pdo, 'SELECT r.slug AS role, u.status FROM staff_users u JOIN roles r ON r.id = u.role_id WHERE u.id = ?', [$userId])->fetch();
            $this->audit->record($me->userId, 'staff.update', 'staff_user', $userId, $before, is_array($after) ? $after : null, $ip);
        });
    }

    /**
     * GET /admin/invitations/{token}: what the accept page shows.
     *
     * @return array{email: string, name: string, role: string, expiresAt: string|null}
     */
    public function invitation(string $token): array
    {
        $row = $this->validInvitation($token, false);

        return ['email' => (string) $row['email'], 'name' => (string) $row['name'], 'role' => (string) $row['role_name'], 'expiresAt' => self::iso($row['expires_at'])];
    }

    /**
     * POST /admin/invitations/{token}/accept {name, password}: activates the account and signs in.
     *
     * @param array<string, mixed> $body
     * @return array{token: string, expiresAt: \DateTimeImmutable, userId: int}
     */
    public function acceptInvitation(string $token, array $body, string $csrf, string $ip, string $userAgent): array
    {
        $name = is_string($body['name'] ?? null) ? mb_substr(trim($body['name']), 0, 120) : '';
        $password = is_string($body['password'] ?? null) ? $body['password'] : '';
        $fields = [];
        if ($name === '') {
            $fields['name'] = 'Vyplňte jméno.';
        }
        $problem = StaffAuthService::passwordProblem($password);
        if ($problem !== null) {
            $fields['password'] = $problem;
        }
        if ($fields !== []) {
            throw ApiError::validation($fields);
        }

        return Database::transaction($this->pdo, function () use ($token, $name, $password, $csrf, $ip, $userAgent): array {
            $row = $this->validInvitation($token, true);
            $userId = (int) $row['staff_user_id'];
            $now = $this->clock->nowDb();
            Database::run($this->pdo, 'UPDATE staff_invitations SET accepted_at = ? WHERE id = ?', [$now, $row['id']]);
            Database::run($this->pdo, 'UPDATE staff_users SET name = ?, password_hash = ?, status = \'active\', last_login_at = ?, updated_at = ? WHERE id = ?', [
                $name, password_hash($password, PASSWORD_ARGON2ID), $now, $now, $userId,
            ]);
            $this->audit->record($userId, 'staff.invite_accepted', 'staff_user', $userId, null, null, $ip);

            return $this->sessions->create($userId, false, $csrf, $ip, $userAgent) + ['userId' => $userId];
        });
    }

    /** @return array<string, mixed> */
    private function validInvitation(string $token, bool $lock): array
    {
        $row = $token === '' ? false : Database::run($this->pdo, 'SELECT i.id, i.staff_user_id, i.expires_at, u.email, u.name, u.status, r.name AS role_name
            FROM staff_invitations i JOIN staff_users u ON u.id = i.staff_user_id JOIN roles r ON r.id = u.role_id
            WHERE i.token_hash = ? AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > ?' . ($lock ? ' FOR UPDATE' : ''), [
            Tokens::hash($token), $this->clock->nowDb(),
        ])->fetch();
        if (!is_array($row) || $row['status'] !== 'invited') {
            throw new ApiError(410, 'invitation_invalid', 'Pozvánka vypršela nebo už byla použita. Požádejte majitele o novou.');
        }

        return $row;
    }

    private function sendInvitation(int $userId, string $email, string $name, string $role, StaffSession $me): void
    {
        $now = $this->clock->now();
        $token = Tokens::random();
        // Only the newest link works.
        Database::run($this->pdo, 'UPDATE staff_invitations SET revoked_at = ? WHERE staff_user_id = ? AND accepted_at IS NULL AND revoked_at IS NULL', [
            $now->format(Clock::DB_FORMAT), $userId,
        ]);
        Database::run($this->pdo, 'INSERT INTO staff_invitations (staff_user_id, token_hash, invited_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?)', [
            $userId, Tokens::hash($token), $me->userId, $now->format(Clock::DB_FORMAT),
            $now->modify('+' . self::INVITE_DAYS . ' days')->format(Clock::DB_FORMAT),
        ]);
        $roleName = (string) Database::run($this->pdo, 'SELECT name FROM roles WHERE slug = ?', [$role])->fetchColumn();
        $this->outbox->enqueue($this->invitationEmail($email, $name, $roleName, $me->name, $token), 'staff_user:' . $userId);
    }

    private function invitationEmail(string $email, string $name, string $roleName, string $inviter, string $token): EmailMessage
    {
        $shop = $this->settings->emailShop();
        $forms = $this->settings->shopNameForms();
        $url = rtrim($this->adminUrl, '/') . '/pozvanka#token=' . rawurlencode($token);
        $subject = 'Pozvánka do administrace ' . $forms['genitive'];
        $rendered = (new EmailLayout($shop))->render(
            $subject,
            'Pozvánka platí ' . self::INVITE_DAYS . ' dní.',
            'Pozvánka do administrace',
            [
                'Dobrý den,',
                $inviter . ' vás zve do administrace ' . $forms['genitive'] . ' s rolí ' . $roleName . '. Jméno a heslo si nastavíte tlačítkem níže.',
            ],
            ['label' => 'Přijmout pozvánku', 'url' => $url],
            'Pozvánka platí ' . self::INVITE_DAYS . ' dní a jde použít jen jednou. Pokud ji nečekáte, e-mail ignorujte.',
        );

        return new EmailMessage('staff_invitation', $email, $name, $subject, $rendered['html'], $rendered['text']);
    }

    /** @return array<string, mixed> */
    private function lockUser(int $userId): array
    {
        $user = Database::run($this->pdo, 'SELECT u.id, u.email, u.name, u.status, u.password_hash, r.slug AS role_slug
            FROM staff_users u JOIN roles r ON r.id = u.role_id WHERE u.id = ? FOR UPDATE', [$userId])->fetch();
        if (!is_array($user)) {
            throw new ApiError(404, 'not_found', 'Uživatel nenalezen.');
        }

        return $user;
    }

    private function activeOwners(): int
    {
        return (int) Database::run($this->pdo, 'SELECT COUNT(*) FROM staff_users u JOIN roles r ON r.id = u.role_id WHERE r.slug = ? AND u.status = \'active\' FOR UPDATE', [self::OWNER])->fetchColumn();
    }

    private function roleId(string $slug): ?int
    {
        $id = Database::run($this->pdo, 'SELECT id FROM roles WHERE slug = ?', [$slug])->fetchColumn();

        return $id === false ? null : (int) $id;
    }

    private static function iso(mixed $value): ?string
    {
        return ReservationRepository::iso($value === null ? null : (string) $value);
    }
}
