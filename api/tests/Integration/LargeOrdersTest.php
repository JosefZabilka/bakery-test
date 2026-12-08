<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Support\Database;

/** Velké objednávky (V01–V06): flag from the phase 4 threshold, split into parts, part done/reopen, roles. */
final class LargeOrdersTest extends Phase5TestCase
{
    private int $big;
    private int $small;

    protected function setUp(): void
    {
        parent::setUp();
        $this->big = $this->todayOrder([[$this->roll, 80], [$this->vanocka, 4], [$this->bread, 2]]);
        $this->small = $this->todayOrder([[$this->bread, 1]]);
        $this->loginOwner();
    }

    public function testLargeFlagFollowsTheSharedThreshold(): void
    {
        $list = $this->getJson('/api/v1/admin/large-orders?date=' . self::TODAY);
        self::assertSame([$this->big], array_column($list['orders'], 'id'));
        self::assertSame(['minQty' => 20, 'minTotalCzk' => 1500], $list['threshold']);
        self::assertSame(['total' => 1, 'split' => 0, 'notSplit' => 1, 'ready' => 0], $list['counts']);
        self::assertFalse($list['orders'][0]['split'], 'V04 «zatím nerozdělená»');

        $rows = array_column($this->getJson('/api/v1/admin/reservations?date=' . self::TODAY)['reservations'], null, 'id');
        self::assertTrue($rows[$this->big]['large']);
        self::assertFalse($rows[$this->small]['large']);
        self::assertSame(0, $rows[$this->big]['progress']['items']['done']);
        self::assertTrue($this->getJson('/api/v1/admin/reservations/' . $this->big)['reservation']['large']);

        // One setting for Statistiky and Velká (Q22): raising it drops the flag.
        $this->send('PUT', '/api/v1/admin/settings/large-orders', ['minQty' => 100, 'minTotalCzk' => 5000], 200);
        self::assertSame([], $this->getJson('/api/v1/admin/large-orders?date=' . self::TODAY)['orders']);
    }

    public function testSplitIntoPartsWithOneLineInTwoBatches(): void
    {
        $rolls = $this->itemId($this->big, $this->roll);
        $vanocky = $this->itemId($this->big, $this->vanocka);
        $bread = $this->itemId($this->big, $this->bread);
        $production = $this->send('PUT', "/api/v1/admin/reservations/{$this->big}/parts", ['parts' => [
            ['name' => 'Ranní várka', 'dueTime' => '06:30', 'items' => [['itemId' => $rolls, 'qty' => 40], ['itemId' => $bread]]],
            ['name' => 'Dopolední várka', 'dueTime' => '', 'items' => [['itemId' => $rolls, 'qty' => 40], ['itemId' => $vanocky]]],
        ]], 200)['production'];
        self::assertTrue($production['split']);
        self::assertSame(['Ranní várka', 'Dopolední várka'], array_column($production['parts'], 'name'), 'by due time, no time last');
        self::assertSame(['06:30', null], array_column($production['parts'], 'dueTime'));
        self::assertArrayNotHasKey('baker', $production['parts'][0]);
        // The list rows say «části 0/2»; unsplit orders have parts null.
        $rows = array_column($this->getJson('/api/v1/admin/reservations?date=' . self::TODAY)['reservations'], null, 'id');
        self::assertSame(['total' => 2, 'done' => 0], $rows[$this->big]['parts']);
        self::assertNull($rows[$this->small]['parts']);
        $this->send('POST', '/api/v1/admin/parts/' . $production['parts'][0]['id'] . '/done', [], 200);
        self::assertSame(['total' => 2, 'done' => 1], array_column($this->getJson('/api/v1/admin/reservations?date=' . self::TODAY)['reservations'], null, 'id')[$this->big]['parts']);
        self::assertSame([[40, 2], [4, 40]], array_map(static fn(array $p): array => array_column($p['items'], 'qty'), $production['parts']));
        self::assertSame([], $production['unassigned']);

        // Q16: the rolls are two rows now; customers, e-mails and stock still see one line of 80.
        self::assertSame(4, $this->countRows("SELECT COUNT(*) FROM reservation_items WHERE reservation_id = {$this->big}"));
        $detail = $this->getJson('/api/v1/admin/reservations/' . $this->big)['reservation'];
        self::assertSame([['Rohlík', 80], ['Vánočka', 4], ['Kváskový chléb', 2]], array_map(static fn(array $i): array => [$i['name'], $i['qty']], $detail['items']));
        self::assertSame(86, $detail['pieces']);
        $day = $this->getJson('/api/v1/admin/production?date=' . self::TODAY);
        $roll = array_column($day['products'], null, 'productId')[$this->roll];
        self::assertSame([80, 80, 1], [$roll['reserved'], $roll['large'], count($roll['orders'])]);
        self::assertSame(['Ranní várka', 'Dopolední várka'], array_column(array_column($roll['orders'][0]['items'], 'part'), 'name'));

        // Re-split keeps the part ids sent; dropping the split merges the rows back.
        $ids = array_column($production['parts'], 'id');
        $resplit = $this->send('PUT', "/api/v1/admin/reservations/{$this->big}/parts", ['parts' => [
            ['id' => $ids[0], 'name' => 'Vše', 'items' => array_map(static fn(array $r): array => ['itemId' => (int) $r['id']], $this->itemRows($this->big))],
        ]], 200)['production'];
        self::assertSame([$ids[0]], array_column($resplit['parts'], 'id'));
        $none = $this->send('PUT', "/api/v1/admin/reservations/{$this->big}/parts", ['parts' => []], 200)['production'];
        self::assertFalse($none['split']);
        self::assertSame(3, $this->countRows("SELECT COUNT(*) FROM reservation_items WHERE reservation_id = {$this->big}"));
        self::assertSame(80, (int) Database::run($this->pdo, 'SELECT qty FROM reservation_items WHERE id = ?', [$rolls])->fetchColumn());
        self::assertSame(0, $this->countRows('SELECT COUNT(*) FROM order_parts'));
        self::assertSame(3, $this->countRows("SELECT COUNT(*) FROM audit_log WHERE action = 'reservation.parts'"));
    }

    public function testSplitValidation(): void
    {
        $rolls = $this->itemId($this->big, $this->roll);
        $vanocky = $this->itemId($this->big, $this->vanocka);
        $bread = $this->itemId($this->big, $this->bread);
        $foreign = $this->itemId($this->small, $this->bread);
        $path = "/api/v1/admin/reservations/{$this->big}/parts";

        $fields = $this->send('PUT', $path, ['parts' => [
            ['name' => ' ', 'items' => [['itemId' => $rolls]]],
            ['name' => 'Várka', 'dueTime' => '25:00', 'items' => [['itemId' => $vanocky]]],
            ['name' => 'várka', 'items' => [['itemId' => $foreign]]],
            ['name' => str_repeat('x', 61), 'items' => []],
        ]], 422)['error']['fields'];
        self::assertSame('Napište název části.', $fields['parts.0.name']);
        self::assertSame('Čas zadejte jako HH:MM.', $fields['parts.1.dueTime']);
        self::assertSame('Části musí mít různé názvy.', $fields['parts.2.name']);
        self::assertSame('Položka k objednávce nepatří.', $fields['parts.2.items.0']);
        self::assertArrayHasKey('parts.3.name', $fields);
        self::assertArrayHasKey('parts.3.items', $fields);

        // Every item exactly once (V06): the bread is missing, the rolls are over-assigned.
        $error = $this->send('PUT', $path, ['parts' => [
            ['name' => 'A', 'items' => [['itemId' => $rolls, 'qty' => 50], ['itemId' => $vanocky]]],
            ['name' => 'B', 'items' => [['itemId' => $rolls, 'qty' => 40]]],
        ]], 422)['error'];
        self::assertSame([[$rolls, 80, 90], [$bread, 2, 0]], array_map(static fn(array $i): array => [$i['itemId'], $i['qty'], $i['assigned']], $error['items']));
        self::assertSame(0, $this->countRows('SELECT COUNT(*) FROM order_parts'), 'nothing saved');

        // Handed-over orders can't be split.
        $this->send('POST', "/api/v1/admin/reservations/{$this->big}/hand-over", null, 200);
        self::assertSame('not_editable', $this->send('PUT', $path, ['parts' => []], 409)['error']['code']);
    }

    public function testSplitStillWorksWithOldBakerData(): void
    {
        $rolls = $this->itemId($this->big, $this->roll);
        $vanocky = $this->itemId($this->big, $this->vanocka);
        $bread = $this->itemId($this->big, $this->bread);
        $path = "/api/v1/admin/reservations/{$this->big}/parts";
        $parts = $this->send('PUT', $path, ['parts' => [
            ['name' => 'Ranní várka', 'items' => [['itemId' => $rolls], ['itemId' => $bread]]],
            ['name' => 'Dopolední várka', 'items' => [['itemId' => $vanocky]]],
        ]], 200)['production']['parts'];
        // Upgraded install: the first part was assigned to a baker before the picker was removed.
        Database::run($this->pdo, "INSERT INTO bakers (name, staff_user_id, sort, created_at) VALUES ('Honza', NULL, 0, '2026-11-01 08:00:00')");
        $honza = (int) $this->pdo->lastInsertId();
        Database::run($this->pdo, 'UPDATE order_parts SET baker_id = ? WHERE id = ?', [$honza, $parts[0]['id']]);

        $production = $this->getJson("/api/v1/admin/reservations/{$this->big}")['reservation']['production'];
        self::assertSame(['Ranní várka', 'Dopolední várka'], array_column($production['parts'], 'name'));
        self::assertArrayNotHasKey('baker', $production['parts'][0]);

        // An old admin tab still sends bakerId (even an unknown one): ignored, the split saves.
        $production = $this->send('PUT', $path, ['parts' => [
            ['id' => $parts[0]['id'], 'name' => 'Ranní várka', 'bakerId' => 999, 'items' => [['itemId' => $rolls], ['itemId' => $bread]]],
            ['id' => $parts[1]['id'], 'name' => 'Dopolední várka', 'bakerId' => $honza, 'items' => [['itemId' => $vanocky]]],
        ]], 200)['production'];
        self::assertSame([$parts[0]['id'], $parts[1]['id']], array_column($production['parts'], 'id'));
        self::assertSame(0, $this->countRows('SELECT COUNT(*) FROM order_parts WHERE baker_id IS NOT NULL'));
        self::assertSame(1, $this->countRows('SELECT COUNT(*) FROM bakers'), 'old baker rows stay');

        // Unsplit still works too.
        self::assertFalse($this->send('PUT', $path, ['parts' => []], 200)['production']['split']);
    }

    public function testPartDoneAndBackToProductionFromTheAdminAndTheTablet(): void
    {
        $rolls = $this->itemId($this->big, $this->roll);
        $vanocky = $this->itemId($this->big, $this->vanocka);
        $bread = $this->itemId($this->big, $this->bread);
        $parts = $this->send('PUT', "/api/v1/admin/reservations/{$this->big}/parts", ['parts' => [
            ['name' => 'Rohlíky', 'items' => [['itemId' => $rolls]]],
            ['name' => 'Zbytek', 'items' => [['itemId' => $vanocky], ['itemId' => $bread]]],
        ]], 200)['production']['parts'];

        // A baker (Pekař) in the admin: «Část je hotová».
        $this->loginAs('pekar');
        $done = $this->send('POST', "/api/v1/admin/parts/{$parts[0]['id']}/done", [], 200);
        self::assertTrue($done['part']['progress']['done']);
        self::assertSame('in_production', $done['results'][0]['order']['status']);

        // The tablet finishes the rest as one replayable part action.
        $this->signInDevice();
        $body = ['clientEventId' => 'part-zbytek-0001', 'expectedVersions' => [(string) $vanocky => 1, (string) $bread => 1]];
        $r = $this->asDevice(fn(): array => $this->send('POST', "/api/v1/workshop/parts/{$parts[1]['id']}/done", $body, 200));
        self::assertSame('ready', $r['results'][1]['order']['status']);
        $again = $this->asDevice(fn(): array => $this->send('POST', "/api/v1/workshop/parts/{$parts[1]['id']}/done", $body, 200));
        self::assertSame([true, true], array_column($again['results'], 'replayed'));
        self::assertCount(1, $this->outbox('E04'));
        self::assertSame(1, $this->getJson('/api/v1/admin/large-orders?date=' . self::TODAY)['counts']['ready']);

        // «Vrátit do výroby»: the part's items back to K upečení, the order back to Ve výrobě.
        $reopen = $this->send('POST', "/api/v1/admin/parts/{$parts[1]['id']}/reopen", [], 200);
        self::assertSame(['to_bake', 'to_bake'], array_column($reopen['part']['items'], 'status'));
        self::assertSame('in_production', $this->orderStatus($this->big));
        $this->send('POST', '/api/v1/admin/parts/999999/done', [], 404);
    }

    public function testAdminItemStatusWithVersionCheck(): void
    {
        $rolls = $this->itemId($this->big, $this->roll);
        $r = $this->send('POST', "/api/v1/admin/items/{$rolls}/status", ['status' => 'baked', 'expectedVersion' => 1], 200);
        self::assertSame(['baked', 'in_production'], [$r['item']['status'], $r['order']['status']]);
        self::assertSame('qty_changed', $this->send('POST', "/api/v1/admin/items/{$rolls}/status", ['status' => 'packed', 'expectedVersion' => 7], 409)['error']['code']);
        $this->send('POST', "/api/v1/admin/items/{$rolls}/status", ['status' => 'done'], 422);
        $this->send('POST', '/api/v1/admin/items/999999/status', ['status' => 'packed'], 404);
        $event = Database::run($this->pdo, 'SELECT staff_user_id, device_id, client_event_id FROM item_progress_events WHERE result = \'ok\' LIMIT 1')->fetch();
        self::assertIsArray($event);
        self::assertNotNull($event['staff_user_id']);
        self::assertNull($event['device_id']);
    }

    public function testAnonymisingTheCustomerRenamesPartsEverywhere(): void
    {
        $this->send('PUT', "/api/v1/admin/reservations/{$this->big}/parts", ['parts' => [
            ['name' => 'Oslava Jany Novákové', 'items' => array_map(static fn(array $r): array => ['itemId' => (int) $r['id']], $this->itemRows($this->big))],
        ]], 200);
        $this->send('POST', "/api/v1/admin/customers/{$this->jana}/anonymise", ['confirm_email' => 'jana@example.cz'], 200);
        self::assertSame(['Část 1'], array_column(Database::all($this->pdo, 'SELECT name FROM order_parts'), 'name'));
        self::assertSame(0, $this->countRows("SELECT COUNT(*) FROM audit_log WHERE CONCAT(COALESCE(before_json, ''), COALESCE(after_json, '')) LIKE '%Novák%'"));
    }

    public function testRolesAreCheckedOnTheServer(): void
    {
        $rolls = $this->itemId($this->big, $this->roll);
        $parts = ['parts' => [['name' => 'A', 'items' => array_map(static fn(array $r): array => ['itemId' => (int) $r['id']], $this->itemRows($this->big))]]];

        // Prodavač: sees production and large orders, may not split or tick.
        $this->loginAs('prodavac');
        $this->getJson('/api/v1/admin/large-orders');
        $this->send('PUT', '/api/v1/admin/production/' . self::TODAY . "/estimates/{$this->roll}/baked", ['baked' => true], 403);
        $this->getJson('/api/v1/admin/production?date=' . self::TODAY);
        self::assertSame('forbidden', $this->send('PUT', "/api/v1/admin/reservations/{$this->big}/parts", $parts, 403)['error']['code']);
        $this->send('POST', "/api/v1/admin/items/{$rolls}/status", ['status' => 'packed'], 403);
        $this->send('POST', '/api/v1/admin/parts/1/done', [], 403);

        // Pekař: splits and ticks, but marks no order Nevyzvednutá / Připravená (reservations.manage).
        $this->loginAs('pekar');
        $this->send('PUT', "/api/v1/admin/reservations/{$this->big}/parts", $parts, 200);
        $this->send('POST', "/api/v1/admin/items/{$rolls}/status", ['status' => 'packed'], 200);
        $this->send('PUT', '/api/v1/admin/production/' . self::TODAY . "/estimates/{$this->roll}/baked", ['baked' => true], 200);
        $this->send('POST', "/api/v1/admin/reservations/{$this->big}/no-show", null, 403);
        $this->send('POST', "/api/v1/admin/reservations/{$this->big}/ready", null, 403);

        // Signed out: nothing.
        $this->newBrowser();
        $this->getJson('/api/v1/admin/large-orders', 401);
    }
}
