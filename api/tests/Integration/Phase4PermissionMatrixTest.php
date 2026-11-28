<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Auth\Permissions as P;
use PHPUnit\Framework\Attributes\DataProvider;

/**
 * Every phase 4 endpoint × every role: the server refuses (403) exactly the roles without
 * the permission; hiding a menu item is never the check. Bodies are empty, so allowed
 * roles get a validation/404 answer and nothing changes.
 */
final class Phase4PermissionMatrixTest extends AdminPhase4TestCase
{
    private const RANGE = 'from=2026-11-16&to=2026-11-22';

    /** @return list<array{0: string, 1: string, 2: string}> */
    private function endpoints(int $customer): array
    {
        return [
            ['GET', '/api/v1/admin/users', P::USERS_MANAGE],
            ['POST', '/api/v1/admin/users', P::USERS_MANAGE],
            ['PATCH', '/api/v1/admin/users/999999', P::USERS_MANAGE],
            ['POST', '/api/v1/admin/users/999999/resend-invite', P::USERS_MANAGE],
            ['GET', '/api/v1/admin/roles', P::USERS_MANAGE],
            ['GET', '/api/v1/admin/workshop', P::USERS_MANAGE],
            ['PUT', '/api/v1/admin/workshop/pin', P::USERS_MANAGE],
            ['GET', '/api/v1/admin/workshop/bakers', P::USERS_MANAGE],
            ['PUT', '/api/v1/admin/workshop/bakers', P::USERS_MANAGE],
            ['GET', '/api/v1/admin/email-templates', P::SETTINGS_MANAGE],
            ['PATCH', '/api/v1/admin/email-templates/E08', P::SETTINGS_MANAGE],
            ['GET', '/api/v1/admin/email-log', P::MESSAGES_VIEW],
            ['GET', '/api/v1/admin/system-status', P::SYSTEM_VIEW],
            ['GET', '/api/v1/admin/settings/large-orders', P::SETTINGS_MANAGE],
            ['PUT', '/api/v1/admin/settings/large-orders', P::SETTINGS_MANAGE],
            ['GET', '/api/v1/admin/customers', P::CUSTOMERS_VIEW],
            ['GET', "/api/v1/admin/customers/{$customer}", P::CUSTOMERS_VIEW],
            ['GET', "/api/v1/admin/customers/{$customer}/orders", P::CUSTOMERS_VIEW],
            ['PATCH', "/api/v1/admin/customers/{$customer}", P::CUSTOMERS_MANAGE],
            ['POST', '/api/v1/admin/customers/999999/block', P::CUSTOMERS_MANAGE],
            ['POST', '/api/v1/admin/customers/999999/unblock', P::CUSTOMERS_MANAGE],
            ['POST', '/api/v1/admin/customers/999999/export', P::CUSTOMERS_GDPR],
            ['POST', "/api/v1/admin/customers/{$customer}/anonymise", P::CUSTOMERS_GDPR],
            ['DELETE', "/api/v1/admin/customers/{$customer}", P::CUSTOMERS_GDPR],
            ['GET', '/api/v1/admin/stats/summary?' . self::RANGE, P::STATS_VIEW],
            ['GET', '/api/v1/admin/stats/series?' . self::RANGE, P::STATS_VIEW],
            ['GET', '/api/v1/admin/stats/top-products?' . self::RANGE, P::STATS_VIEW],
            ['GET', '/api/v1/admin/stats/heatmap?' . self::RANGE, P::STATS_VIEW],
            ['GET', '/api/v1/admin/stats/large-orders?' . self::RANGE, P::STATS_VIEW],
            ['POST', '/api/v1/admin/stats/export', P::STATS_EXPORT],
        ];
    }

    /** @return iterable<string, array{0: string}> */
    public static function roles(): iterable
    {
        foreach (array_keys(P::roles()) as $role) {
            yield $role => [$role];
        }
    }

    #[DataProvider('roles')]
    public function testRoleGetsExactlyItsEndpoints(string $role): void
    {
        $customer = $this->customerRow('Jana Nováková', 'jana@example.cz');
        $this->accountFor($customer, 'jana@example.cz');
        $this->loginAs($role);
        $permissions = P::roles()[$role]['permissions'];
        foreach ($this->endpoints($customer) as [$method, $path, $permission]) {
            $status = $this->request($method, $path, $method === 'GET' ? null : [])->getStatusCode();
            if (in_array($permission, $permissions, true)) {
                self::assertNotContains($status, [401, 403], "{$role} {$method} {$path} should be allowed");
                self::assertLessThan(500, $status, "{$role} {$method} {$path}");
            } else {
                self::assertSame(403, $status, "{$role} {$method} {$path} needs {$permission}");
            }
        }
        // Nothing was changed by the probes.
        self::assertSame('Jana Nováková', $this->getJsonAsOwner($customer));
    }

    public function testSignedOutGets401Everywhere(): void
    {
        $this->newBrowser();
        foreach ($this->endpoints(1) as [$method, $path]) {
            self::assertSame(401, $this->request($method, $path, $method === 'GET' ? null : [])->getStatusCode(), "{$method} {$path}");
        }
        self::assertSame(401, $this->request('GET', '/api/v1/admin/exports/1')->getStatusCode());
        self::assertSame(401, $this->request('GET', '/api/v1/admin/exports/1/download')->getStatusCode());
    }

    private function getJsonAsOwner(int $customer): string
    {
        $this->loginOwner();

        return (string) $this->getJson("/api/v1/admin/customers/{$customer}")['customer']['name'];
    }
}
