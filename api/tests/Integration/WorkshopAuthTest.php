<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Support\Database;

/** Workshop PIN sign-in (T01–T03, T15, T16, TM01–TM04) and the device's narrow scope. */
final class WorkshopAuthTest extends Phase5TestCase
{
    public function testNoPinYet(): void
    {
        $this->newBrowser();
        self::assertSame('pin_not_set', $this->send('POST', '/api/v1/workshop/auth/pin', ['pin' => '2580'], 409)['error']['code']);
        $session = $this->getJson('/api/v1/workshop/auth/session');
        self::assertNull($session['device']);
        self::assertFalse($session['pin']['set']);
    }

    public function testWrongPinsWarnFromTheThirdAndLockForFiveMinutes(): void
    {
        $this->loginOwner();
        $this->send('PUT', '/api/v1/admin/workshop/pin', ['pin' => self::PIN], 200);
        $this->newBrowser();

        self::assertSame('validation_failed', $this->send('POST', '/api/v1/workshop/auth/pin', ['pin' => '12a4'], 422)['error']['code']);
        $first = $this->send('POST', '/api/v1/workshop/auth/pin', ['pin' => '1111'], 401)['error'];
        self::assertSame(['pin_invalid', 4, false], [$first['code'], $first['attemptsLeft'], $first['warning']]);
        $this->send('POST', '/api/v1/workshop/auth/pin', ['pin' => '1112'], 401);
        $third = $this->send('POST', '/api/v1/workshop/auth/pin', ['pin' => '1113'], 401)['error'];
        self::assertSame([2, true], [$third['attemptsLeft'], $third['warning']]);
        self::assertStringContainsString('Zbývají 2 pokusy', $third['message']);
        $this->send('POST', '/api/v1/workshop/auth/pin', ['pin' => '1114'], 401);
        $locked = $this->send('POST', '/api/v1/workshop/auth/pin', ['pin' => '1115'], 423)['error'];
        self::assertSame(['pin_locked', 300], [$locked['code'], $locked['retryAfterSeconds']]);
        self::assertSame('2026-11-27T11:05:00+01:00', $locked['lockedUntil']);

        // Even the right PIN waits out the lock; the PIN screen can show the countdown after a reload.
        self::assertSame('pin_locked', $this->send('POST', '/api/v1/workshop/auth/pin', ['pin' => self::PIN], 423)['error']['code']);
        self::assertSame(300, $this->getJson('/api/v1/workshop/auth/session')['pin']['retryAfterSeconds']);
        self::assertSame(0, $this->countRows('SELECT COUNT(*) FROM workshop_sessions'));

        $this->clock->advance('+5 minutes');
        $ok = $this->send('POST', '/api/v1/workshop/auth/pin', ['pin' => self::PIN], 200);
        self::assertSame('Dílna', $ok['device']['name']);
        self::assertSame(1, $this->countRows('SELECT COUNT(*) FROM workshop_devices WHERE failed_attempts = 0 AND locked_until IS NULL'));
        self::assertSame(0, $this->countRows("SELECT COUNT(*) FROM audit_log WHERE after_json LIKE '%" . self::PIN . "%'"), 'the PIN is never logged');
    }

    public function testDeviceSessionOpensOnlyWorkshopRoutes(): void
    {
        $this->signInDevice();
        $this->asDevice(function (): void {
            $session = $this->getJson('/api/v1/workshop/auth/session');
            self::assertSame('Dílna', $session['device']['name']);
            self::assertArrayHasKey('csrfToken', $session);
            $this->getJson('/api/v1/workshop/orders');
            $this->getJson('/api/v1/workshop/bakers');
            // The device is not a staff member: no admin route opens.
            self::assertSame('unauthenticated', $this->getJson('/api/v1/admin/reservations', 401)['error']['code']);
            self::assertSame('unauthenticated', $this->getJson('/api/v1/admin/production', 401)['error']['code']);
        });
        // …and a staff session (even the owner's) opens no workshop route.
        self::assertSame('unauthenticated', $this->getJson('/api/v1/workshop/orders', 401)['error']['code']);
        $this->send('POST', '/api/v1/workshop/ticks', ['events' => []], 401);

        // A staff user with role Dílna can't use the admin either (phase 4 permission map).
        $this->loginAs('dilna');
        self::assertSame('forbidden', $this->getJson('/api/v1/admin/production', 403)['error']['code']);
        self::assertSame('forbidden', $this->getJson('/api/v1/admin/large-orders', 403)['error']['code']);
    }

    public function testTicksNeedTheSessionsCsrfToken(): void
    {
        $this->signInDevice();
        $this->asDevice(function (): void {
            $response = $this->request('POST', '/api/v1/workshop/ticks', ['events' => []], [], false);
            self::assertSame(403, $response->getStatusCode());
            // A CSRF cookie pair that isn't bound to this device session is refused as well.
            $this->cookies['bakery_csrf'] = 'not-the-bound-token-0123456789';
            self::assertSame('csrf_failed', $this->send('POST', '/api/v1/workshop/ticks', ['events' => []], 403)['error']['code']);
        });
    }

    public function testLogoutAndNewPinSignTheDeviceOut(): void
    {
        $this->signInDevice();
        $this->asDevice(function (): void {
            $response = $this->request('POST', '/api/v1/workshop/auth/logout');
            self::assertSame(204, $response->getStatusCode());
            $this->getJson('/api/v1/workshop/orders', 401);
            $this->send('POST', '/api/v1/workshop/auth/pin', ['pin' => self::PIN], 200);
            $this->getJson('/api/v1/workshop/orders');
        });

        // The owner rotates the PIN: every device session ends.
        $this->send('PUT', '/api/v1/admin/workshop/pin', ['pin' => '7391'], 200);
        self::assertSame(0, $this->countRows('SELECT COUNT(*) FROM workshop_sessions'));
        $this->asDevice(function (): void {
            $this->getJson('/api/v1/workshop/orders', 401);
            $this->send('POST', '/api/v1/workshop/auth/pin', ['pin' => self::PIN], 401);
            $this->send('POST', '/api/v1/workshop/auth/pin', ['pin' => '7391'], 200);
        });
    }

    public function testBakersHaveIdsThatSurviveSavingTheList(): void
    {
        $pekar = $this->createStaff('pekar@test.cz', 'heslo-pekar-1', 'pekar');
        Database::run($this->pdo, "UPDATE staff_users SET name = 'Tomáš Pekař' WHERE id = ?", [$pekar]);
        $this->loginOwner();
        $bakers = $this->send('PUT', '/api/v1/admin/workshop/bakers', ['names' => ['Honza', 'Marie']], 200)['bakers'];
        self::assertSame(['Tomáš Pekař', 'Honza', 'Marie'], array_column($bakers, 'name'));
        self::assertNotContains(null, array_column($bakers, 'id'), 'users with role Pekař have a bakers row too');
        $honza = $bakers[1]['id'];

        $again = $this->send('PUT', '/api/v1/admin/workshop/bakers', ['names' => ['Marie', 'honza', 'Eva']], 200)['bakers'];
        self::assertSame($honza, array_column($again, 'id', 'name')['honza'], 'same name keeps its id');
        self::assertSame(['Tomáš Pekař', 'Marie', 'honza', 'Eva'], array_column($again, 'name'));
        self::assertSame(1, $this->countRows('SELECT COUNT(*) FROM bakers WHERE staff_user_id IS NOT NULL'));
    }
}
