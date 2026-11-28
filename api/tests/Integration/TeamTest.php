<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Support\Database;

/** Uživatelé, invitations, roles (U01–U05). */
final class TeamTest extends AdminPhase4TestCase
{
    public function testInviteSendsAnE_mailAndTheInviteeSetsNameAndPassword(): void
    {
        $this->loginOwner();
        $user = $this->send('POST', '/api/v1/admin/users', ['email' => ' Eva@Test.cz ', 'role' => 'prodavac'], 201)['user'];
        self::assertSame('eva@test.cz', $user['email']);
        self::assertSame('invited', $user['status']);
        self::assertSame('prodavac', $user['role']['slug']);
        self::assertFalse($user['invitation']['expired']);
        self::assertSame('2026-12-04', substr((string) $user['invitation']['expiresAt'], 0, 10), 'valid 7 days');

        $mail = $this->outbox('staff_invitation');
        self::assertCount(1, $mail);
        self::assertSame('eva@test.cz', $mail[0]['to_email']);
        self::assertStringContainsString('Prodavač', (string) $mail[0]['text_body']);
        self::assertSame(1, preg_match('~/admin/pozvanka#token=([A-Za-z0-9_-]+)~', (string) $mail[0]['text_body'], $m));
        $token = $m[1];
        self::assertSame(0, $this->countRows("SELECT COUNT(*) FROM staff_invitations WHERE token_hash = '" . $token . "'"), 'only the hash is stored');

        // An invited user can't sign in yet.
        $this->newBrowser();
        self::assertSame(401, $this->login('eva@test.cz', 'Heslo-1234')->getStatusCode());

        $info = $this->getJson('/api/v1/admin/invitations/' . $token)['invitation'];
        self::assertSame('eva@test.cz', $info['email']);
        self::assertSame('Prodavač', $info['role']);

        $weak = $this->send('POST', '/api/v1/admin/invitations/' . $token . '/accept', ['name' => 'Eva', 'password' => 'kratke'], 422);
        self::assertArrayHasKey('password', $weak['error']['fields']);
        $signedIn = $this->send('POST', '/api/v1/admin/invitations/' . $token . '/accept', ['name' => 'Eva Malá', 'password' => 'Heslo-1234'], 200);
        self::assertSame('Eva Malá', $signedIn['user']['name']);
        self::assertContains('reservations.manage', $signedIn['user']['permissions']);
        self::assertNotContains('customers.view', $signedIn['user']['permissions']);
        self::assertSame(200, $this->request('GET', '/api/v1/admin/auth/me')->getStatusCode());

        // The link works once.
        $this->send('POST', '/api/v1/admin/invitations/' . $token . '/accept', ['name' => 'X', 'password' => 'Heslo-1234'], 410);
        $this->newBrowser();
        self::assertSame(200, $this->login('eva@test.cz', 'Heslo-1234')->getStatusCode());
    }

    public function testDuplicateE_mailPointsToTheExistingUser(): void
    {
        $this->loginOwner();
        $error = $this->send('POST', '/api/v1/admin/users', ['email' => self::OWNER_EMAIL, 'role' => 'prodavac'], 409)['error'];
        self::assertSame('user_exists', $error['code']);
        self::assertIsInt($error['userId']);
        $fields = $this->send('POST', '/api/v1/admin/users', ['email' => 'nope', 'role' => 'dilna'], 422)['error']['fields'];
        self::assertArrayHasKey('email', $fields);
        self::assertArrayHasKey('role', $fields, 'the workshop tablet is not invited by e-mail');
    }

    public function testInvitationExpiresAfterSevenDaysAndResendGivesANewLink(): void
    {
        $this->loginOwner();
        $id = $this->send('POST', '/api/v1/admin/users', ['email' => 'petr@test.cz', 'role' => 'pekar'], 201)['user']['id'];
        preg_match('~#token=([A-Za-z0-9_-]+)~', (string) $this->outbox('staff_invitation')[0]['text_body'], $first);
        $this->clock->advance('+7 days +1 minute');
        $this->send('POST', '/api/v1/admin/invitations/' . $first[1] . '/accept', ['name' => 'Petr', 'password' => 'Heslo-1234'], 410);
        $this->loginOwner();
        $users = $this->getJson('/api/v1/admin/users')['users'];
        $petr = array_values(array_filter($users, static fn(array $u): bool => $u['id'] === $id))[0];
        self::assertTrue($petr['invitation']['expired']);

        $this->send('POST', "/api/v1/admin/users/{$id}/resend-invite", null, 200);
        preg_match('~#token=([A-Za-z0-9_-]+)~', (string) $this->outbox('staff_invitation')[1]['text_body'], $second);
        self::assertNotSame($first[1], $second[1]);
        $this->send('POST', '/api/v1/admin/invitations/' . $second[1] . '/accept', ['name' => 'Petr', 'password' => 'Heslo-1234'], 200);
        $this->loginOwner();
        $this->send('POST', "/api/v1/admin/users/{$id}/resend-invite", null, 409);
    }

    public function testBlockSignsOutAtOnceAndUnblockRestores(): void
    {
        $sellerId = $this->loginAs('prodavac');
        $sellerJar = $this->cookies;
        $this->loginOwner();
        $ownerJar = $this->cookies;
        $user = $this->send('PATCH', "/api/v1/admin/users/{$sellerId}", ['blocked' => true], 200)['user'];
        self::assertSame('blocked', $user['status']);
        self::assertSame(0, $this->countRows("SELECT COUNT(*) FROM staff_sessions WHERE staff_user_id = {$sellerId}"));

        $this->cookies = $sellerJar;
        self::assertSame(401, $this->request('GET', '/api/v1/admin/reservations')->getStatusCode());
        $this->cookies = $ownerJar;
        self::assertSame('active', $this->send('PATCH', "/api/v1/admin/users/{$sellerId}", ['blocked' => false], 200)['user']['status']);
        $audit = Database::all($this->pdo, "SELECT action FROM audit_log WHERE entity_type = 'staff_user' AND entity_id = ? ORDER BY id", [(string) $sellerId]);
        self::assertSame(['staff.login', 'staff.update', 'staff.update'], array_column($audit, 'action'));
    }

    public function testRoleChangeTakesEffectOnTheNextRequest(): void
    {
        $sellerId = $this->loginAs('prodavac');
        $sellerJar = $this->cookies;
        self::assertSame(403, $this->request('GET', '/api/v1/admin/customers')->getStatusCode());
        $this->loginOwner();
        self::assertSame('vedouci', $this->send('PATCH', "/api/v1/admin/users/{$sellerId}", ['role' => 'vedouci'], 200)['user']['role']['slug']);
        $this->cookies = $sellerJar;
        self::assertSame(200, $this->request('GET', '/api/v1/admin/customers')->getStatusCode());
        self::assertSame(403, $this->request('GET', '/api/v1/admin/users')->getStatusCode(), 'a manager does not manage users');
    }

    public function testNobodyChangesThemselvesAndAnotherOwnerCanBeDemoted(): void
    {
        $this->loginOwner();
        $ownerId = (int) Database::run($this->pdo, 'SELECT id FROM staff_users WHERE email = ?', [self::OWNER_EMAIL])->fetchColumn();
        self::assertSame('self_change', $this->send('PATCH', "/api/v1/admin/users/{$ownerId}", ['blocked' => true], 409)['error']['code']);
        self::assertSame('self_change', $this->send('PATCH', "/api/v1/admin/users/{$ownerId}", ['role' => 'vedouci'], 409)['error']['code']);

        // Only owners manage users, so the acting owner always remains: another owner can go.
        $second = $this->createStaff('druhy@test.cz', 'heslo-druhy-1', 'majitel');
        $this->send('PATCH', "/api/v1/admin/users/{$second}", ['role' => 'vedouci'], 200);
        $this->send('PATCH', "/api/v1/admin/users/{$second}", ['role' => 'majitel'], 200);
        $this->send('PATCH', "/api/v1/admin/users/{$second}", ['blocked' => true], 200);
        self::assertSame(1, $this->countRows("SELECT COUNT(*) FROM staff_users u JOIN roles r ON r.id = u.role_id WHERE r.slug = 'majitel' AND u.status = 'active'"));
        // The workshop device account isn't edited here.
        $device = $this->createStaff('dilna@test.cz', 'heslo-dilna-1', 'dilna');
        self::assertSame('workshop_device', $this->send('PATCH', "/api/v1/admin/users/{$device}", ['blocked' => true], 409)['error']['code']);
    }

    public function testAManagerCannotManageUsers(): void
    {
        $this->loginAs('vedouci');
        $ownerId = (int) Database::run($this->pdo, 'SELECT id FROM staff_users WHERE email = ?', [self::OWNER_EMAIL])->fetchColumn();
        self::assertSame(403, $this->request('PATCH', "/api/v1/admin/users/{$ownerId}", ['role' => 'vedouci'])->getStatusCode());
        self::assertSame(403, $this->request('POST', '/api/v1/admin/users', ['email' => 'x@test.cz', 'role' => 'prodavac'])->getStatusCode());
        self::assertSame(0, $this->countRows("SELECT COUNT(*) FROM staff_users WHERE email = 'x@test.cz'"));
    }

    public function testRolesListsTheMapWithLabels(): void
    {
        $this->loginOwner();
        $data = $this->getJson('/api/v1/admin/roles');
        $roles = array_column($data['roles'], null, 'slug');
        self::assertTrue($roles['majitel']['locked']);
        self::assertContains('customers.gdpr', $roles['vedouci']['permissions']);
        self::assertContains('stats.export', $roles['vedouci']['permissions']);
        self::assertNotContains('users.manage', $roles['vedouci']['permissions']);
        self::assertNotContains('system.view', $roles['vedouci']['permissions']);
        self::assertSame(['reservations.view', 'reservations.manage', 'production.view', 'messages.view'], $roles['prodavac']['permissions']);
        self::assertSame(['workshop.use'], $roles['dilna']['permissions']);
        self::assertFalse($roles['dilna']['invitable']);
        self::assertSame(1, $roles['majitel']['members']);
        self::assertSame('Exportuje statistiky', array_column($data['permissions'], 'label', 'key')['stats.export']);
    }
}
