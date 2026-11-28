<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Auth\Permissions;
use Bakery\Http\Json;
use Bakery\Http\Middleware\RequirePermission;
use Bakery\Http\Middleware\StaffAuthMiddleware;
use Bakery\Support\Database;

final class PermissionTest extends DatabaseTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        $this->app->get('/api/v1/admin/_probe', static fn($rq, $rs) => Json::respond($rs, ['ok' => true]))
            ->add(new RequirePermission(Permissions::USERS_MANAGE))
            ->add(new StaffAuthMiddleware($this->services->sessions()));
    }

    public function testOwnerPassesAndSellerIsForbidden(): void
    {
        $this->login();
        self::assertSame(200, $this->request('GET', '/api/v1/admin/_probe')->getStatusCode());

        $this->cookies = [];
        $this->createStaff('prodavac@test.cz', 'heslo-prodavace', 'prodavac');
        $this->login('prodavac@test.cz', 'heslo-prodavace');
        $response = $this->request('GET', '/api/v1/admin/_probe');
        self::assertSame(403, $response->getStatusCode());
        self::assertSame('forbidden', $this->json($response)['error']['code']);
    }

    public function testEveryRoleOnlyHasKnownPermissions(): void
    {
        $unknown = Database::run($this->pdo, 'SELECT DISTINCT permission FROM role_permissions')->fetchAll(\PDO::FETCH_COLUMN);
        self::assertSame([], array_values(array_diff($unknown, Permissions::ALL)));
        self::assertSame(count(Permissions::ALL), $this->countRows("SELECT COUNT(*) FROM role_permissions rp JOIN roles r ON r.id = rp.role_id WHERE r.slug = 'majitel'"));
    }
}
