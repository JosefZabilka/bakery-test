<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Support\Database;

/**
 * Workshop ticks (T04–T07, TM06–TM10): statuses Ve výrobě / Připravená, E04, idempotent
 * replay of an offline queue, undo, and conflicts with staff edits.
 */
final class WorkshopTicksTest extends Phase5TestCase
{
    private int $order;
    private int $rolls;
    private int $vanocky;

    protected function setUp(): void
    {
        parent::setUp();
        $this->order = $this->todayOrder([[$this->roll, 30], [$this->vanocka, 2]]);
        $this->rolls = $this->itemId($this->order, $this->roll);
        $this->vanocky = $this->itemId($this->order, $this->vanocka);
        $this->signInDevice();
    }

    public function testFirstTickStartsProductionLastPackMakesItReadyAndQueuesE04(): void
    {
        $list = $this->asDevice(fn(): array => $this->getJson('/api/v1/workshop/orders'));
        self::assertSame([$this->order], array_column($list['orders'], 'id'));
        self::assertSame(['all' => 1, 'in_production' => 0, 'waiting' => 1, 'done' => 0], $list['counts']);
        self::assertArrayNotHasKey('customerEmail', $list['orders'][0]);

        $r = $this->ticks([$this->ev($this->rolls, 'baked')])[0];
        self::assertSame(['ok', 'baked', 'in_production'], [$r['result'], $r['item']['status'], $r['order']['status']]);
        self::assertSame(['done' => 0, 'baked' => 1, 'total' => 2], $r['order']['progress']['items']);

        $results = $this->ticks([$this->ev($this->rolls, 'packed'), $this->ev($this->vanocky, 'packed')]);
        self::assertSame('in_production', $results[0]['order']['status']);
        self::assertSame(['ready', 100, true], [$results[1]['order']['status'], $results[1]['order']['progress']['percent'], $results[1]['order']['progress']['done']]);
        self::assertSame('ready', $this->orderStatus($this->order));
        $history = array_column(Database::all($this->pdo, 'SELECT action, to_status, actor FROM reservation_status_history WHERE reservation_id = ? ORDER BY id', [$this->order]), 'action');
        self::assertSame(['production_start', 'ready_auto'], $history);

        $e04 = $this->outbox('E04');
        self::assertCount(1, $e04);
        self::assertSame(['jana@example.cz', 'pending', 'reservation:' . $this->order], [$e04[0]['to_email'], $e04[0]['status'], $e04[0]['ref']]);
        self::assertSame('2026-11-27 10:02:00', $e04[0]['next_attempt_at'], 'held 2 minutes for the undo');
        self::assertSame('Rezervace č. ' . ($this->order + 2400) . ' je připravená k vyzvednutí', $e04[0]['subject']);
        self::assertStringContainsString("Připraveno k\u{00A0}vyzvednutí", $e04[0]['html_body']);
        self::assertStringContainsString('Dnes, 7:00–9:00', $e04[0]['html_body']);
        self::assertStringContainsString('/o/' . ($this->order + 2400) . '?t=', $e04[0]['html_body']);
        self::assertStringContainsString('Kdy si ji můžete vyzvednout: Dnes, 7:00–9:00', $e04[0]['text_body']);
        self::assertStringContainsString('Rohlík', $e04[0]['text_body']);

        // The admin shows the progress and who ticked it; the web keeps «Potvrzená» + stage.
        $detail = $this->getJson('/api/v1/admin/reservations/' . $this->order)['reservation'];
        self::assertSame(['ready', 'ready'], [$detail['status'], $detail['displayStatus']]);
        self::assertSame(2, $detail['production']['progress']['items']['done']);
        self::assertSame('packed', $detail['production']['unassigned'][0]['status']);
    }

    public function testReplayingTheQueueChangesNothing(): void
    {
        $queue = [$this->ev($this->rolls, 'baked', 1, 'tablet-1-0001'), $this->ev($this->rolls, 'packed', 1, 'tablet-1-0002'), $this->ev($this->vanocky, 'packed', 1, 'tablet-1-0003')];
        $first = $this->ticks($queue);
        self::assertSame([false, false, false], array_column($first, 'replayed'));
        self::assertSame('ready', $this->orderStatus($this->order));

        // The tablet lost the answer (network dropped) and sends the same queue twice more.
        foreach ([1, 2] as $_) {
            $again = $this->ticks($queue);
            self::assertSame(['ok', 'ok', 'ok'], array_column($again, 'result'));
            self::assertSame([true, true, true], array_column($again, 'replayed'));
            self::assertSame('ready', $again[2]['order']['status']);
        }
        self::assertSame(3, $this->countRows('SELECT COUNT(*) FROM item_progress_events'));
        self::assertSame(2, $this->countRows("SELECT COUNT(*) FROM reservation_status_history WHERE reservation_id = {$this->order}"));
        self::assertCount(1, $this->outbox('E04'), 'one e-mail, however often the queue is replayed');

        // A replay in another order of the same ids is still a replay, not a new step.
        $reordered = $this->ticks(array_reverse($queue));
        self::assertSame([true, true, true], array_column($reordered, 'replayed'));
        self::assertSame('packed', $this->itemRows($this->order)[0]['progress_status']);
    }

    public function testUndoWalksBackOneStepAndWithdrawsE04(): void
    {
        $this->ticks([$this->ev($this->rolls, 'baked'), $this->ev($this->rolls, 'packed'), $this->ev($this->vanocky, 'packed')]);
        self::assertSame('pending', $this->outbox('E04')[0]['status']);

        $undo = $this->ticks([$this->ev($this->vanocky, 'undo')])[0];
        self::assertSame(['to_bake', 'in_production'], [$undo['item']['status'], $undo['order']['status']]);
        self::assertSame('cancelled', $this->outbox('E04')[0]['status'], 'the held E04 never leaves');

        // Rolls: packed → baked → K upečení; nothing left in progress → back to Potvrzená.
        self::assertSame('baked', $this->ticks([$this->ev($this->rolls, 'undo')])[0]['item']['status']);
        $last = $this->ticks([$this->ev($this->rolls, 'undo')])[0];
        self::assertSame(['to_bake', 'confirmed'], [$last['item']['status'], $last['order']['status']]);
        self::assertNull($last['item']['doneAt']);
        // Nothing more to undo: accepted, no change.
        self::assertSame(['ok', 'to_bake'], [$this->ticks([$this->ev($this->rolls, 'undo')])[0]['result'], $this->itemRows($this->order)[0]['progress_status']]);
        self::assertSame(['production_start', 'ready_auto', 'ready_reopen', 'production_reset'], array_column(
            Database::all($this->pdo, 'SELECT action FROM reservation_status_history WHERE reservation_id = ? ORDER BY id', [$this->order]),
            'action',
        ));
    }

    public function testE04AfterItsHoldIsNotWithdrawnAndIsOffWhenTheTemplateIsOff(): void
    {
        $this->setSetting('email_e04_enabled', '0');
        $this->ticks([$this->ev($this->rolls, 'packed'), $this->ev($this->vanocky, 'packed')]);
        self::assertSame('ready', $this->orderStatus($this->order));
        self::assertCount(0, $this->outbox('E04'));

        // No e-mail on the order (phone order without one): ready, nothing queued.
        $this->setSetting('email_e04_enabled', '1');
        $phone = $this->order($this->customerRow('Bez E-mailu', null, '+420777000111'), self::TODAY, [[$this->roll, 5]], 'confirmed', ['window_id' => $this->windowId(self::TODAY)]);
        $this->ticks([$this->ev($this->itemId($phone, $this->roll), 'packed')]);
        self::assertSame('ready', $this->orderStatus($phone));
        self::assertCount(0, $this->outbox('E04'));
    }

    public function testStaffChangedQuantityMeanwhileIsAConflict(): void
    {
        // The tablet loaded the order (version 1) and went offline; ticks wait in its queue.
        $detail = $this->asDevice(fn(): array => $this->getJson('/api/v1/workshop/orders/' . $this->order)['order']);
        self::assertSame(1, $detail['unassigned'][0]['version']);
        $this->ticks([$this->ev($this->vanocky, 'packed')]);

        // Meanwhile the shop changes the rolls from 30 to 40 (and keeps the vánočky).
        $this->send('PATCH', '/api/v1/admin/reservations/' . $this->order, ['items' => [
            ['productId' => $this->roll, 'qty' => 40], ['productId' => $this->vanocka, 'qty' => 2],
        ]], 200);
        $rows = $this->itemRows($this->order);
        self::assertSame([$this->rolls, $this->vanocky], array_map('intval', array_column($rows, 'id')), 'edits keep the item rows');
        self::assertSame([2, 1], array_map('intval', array_column($rows, 'version')));
        self::assertSame(['to_bake', 'packed'], array_column($rows, 'progress_status'), 'the untouched line keeps its progress');

        $queued = $this->ev($this->rolls, 'packed', 1, 'tablet-offline-0001');
        $conflict = $this->ticks([$queued])[0];
        self::assertSame(['conflict', 'qty_changed', 40, 2, 'to_bake'], [
            $conflict['result'], $conflict['code'], $conflict['item']['qty'], $conflict['item']['version'], $conflict['item']['status'],
        ]);
        self::assertStringContainsString('označte ji znovu', $conflict['message']);
        self::assertSame('in_production', $this->orderStatus($this->order));
        // Replaying the refused event is refused the same way (idempotent), it is never applied late.
        self::assertSame(['conflict', true], array_values(array_intersect_key($this->ticks([$queued])[0], ['result' => 0, 'replayed' => 0])));

        // «Označit znovu» = a new event with the new version.
        $again = $this->ticks([$this->ev($this->rolls, 'packed', 2)])[0];
        self::assertSame(['ok', 'ready'], [$again['result'], $again['order']['status']]);
    }

    public function testEditOfAReadyOrderReopensProduction(): void
    {
        $this->ticks([$this->ev($this->rolls, 'packed'), $this->ev($this->vanocky, 'packed')]);
        self::assertSame('ready', $this->orderStatus($this->order));
        $this->send('PATCH', '/api/v1/admin/reservations/' . $this->order, ['items' => [
            ['productId' => $this->roll, 'qty' => 30], ['productId' => $this->vanocka, 'qty' => 3],
        ]], 200);
        self::assertSame('in_production', $this->orderStatus($this->order));
        self::assertSame('cancelled', $this->outbox('E04')[0]['status']);
    }

    public function testRemovedItemAndClosedOrderConflicts(): void
    {
        $this->send('PATCH', '/api/v1/admin/reservations/' . $this->order, ['items' => [['productId' => $this->roll, 'qty' => 30]]], 200);
        $gone = $this->ticks([$this->ev($this->vanocky, 'packed')])[0];
        self::assertSame(['conflict', 'item_removed', null], [$gone['result'], $gone['code'], $gone['item']]);

        $this->send('POST', '/api/v1/admin/reservations/' . $this->order . '/hand-over', null, 200);
        $closed = $this->ticks([$this->ev($this->rolls, 'packed')])[0];
        self::assertSame(['conflict', 'order_closed', 'picked_up'], [$closed['result'], $closed['code'], $closed['order']['status']]);
        self::assertSame('to_bake', $this->itemRows($this->order)[0]['progress_status']);
    }

    public function testBadEventsDontStopTheBatchAndIdsCantBeReusedForOtherItems(): void
    {
        $results = $this->ticks([
            ['clientEventId' => 'x', 'itemId' => $this->rolls, 'action' => 'packed', 'expectedVersion' => 1],
            $this->ev($this->rolls, 'fly'),
            ['clientEventId' => 'tablet-1-0009', 'itemId' => $this->rolls, 'action' => 'packed'],
            $this->ev($this->rolls, 'baked', 1, 'tablet-1-0010'),
            $this->ev($this->vanocky, 'baked', 1, 'tablet-1-0010'),
            $this->ev(999999, 'packed'),
        ]);
        self::assertSame(['invalid', 'invalid', 'invalid', 'ok', 'invalid', 'conflict'], array_column($results, 'result'));
        self::assertSame('event_id_reused', $results[4]['code']);
        self::assertSame('item_removed', $results[5]['code']);
        self::assertSame(['baked', 'to_bake'], array_column($this->itemRows($this->order), 'progress_status'));

        $this->asDevice(function (): void {
            $this->send('POST', '/api/v1/workshop/ticks', ['events' => 'nope'], 422);
            $this->send('POST', '/api/v1/workshop/ticks', ['events' => array_fill(0, 101, $this->ev($this->rolls, 'baked'))], 422);
        });
    }

    public function testOldBakerDataAndQueuedBakerIdsAreIgnored(): void
    {
        // Upgraded install: a baker row and an item ticked by him before the picker was removed.
        Database::run($this->pdo, "INSERT INTO bakers (name, staff_user_id, sort, created_at) VALUES ('Honza', NULL, 0, '2026-11-01 08:00:00')");
        $honza = (int) $this->pdo->lastInsertId();
        Database::run($this->pdo, "UPDATE reservation_items SET progress_status = 'baked', done_by = ?, done_by_name = 'Honza', done_at = '2026-11-27 09:00:00' WHERE id = ?", [$honza, $this->vanocky]);

        // A tick queued offline by an older Dílna build still carries bakerId (even an unknown one): it counts, no name.
        $r = $this->ticks([$this->ev($this->rolls, 'packed') + ['bakerId' => $honza]])[0];
        self::assertSame(['ok', 'packed'], [$r['result'], $r['item']['status']]);
        self::assertArrayNotHasKey('doneBy', $r['item']);
        self::assertSame('2026-11-27T11:00:00+01:00', $r['item']['doneAt']);
        $note = Database::run($this->pdo, 'SELECT note, actor FROM reservation_status_history WHERE reservation_id = ? ORDER BY id DESC LIMIT 1', [$this->order])->fetch();
        self::assertSame(['note' => 'Dílna', 'actor' => 'system'], $note);
        $r = $this->ticks([$this->ev($this->vanocky, 'packed') + ['bakerId' => 999999]])[0];
        self::assertSame(['ok', 'packed'], [$r['result'], $r['item']['status']]);
        $rows = Database::all($this->pdo, 'SELECT done_by, done_by_name FROM reservation_items WHERE id IN (?, ?)', [$this->rolls, $this->vanocky]);
        self::assertSame([[null, null], [null, null]], array_map(static fn(array $x): array => [$x['done_by'], $x['done_by_name']], $rows));
        self::assertSame(0, $this->countRows('SELECT COUNT(*) FROM item_progress_events WHERE baker_id IS NOT NULL OR baker_name IS NOT NULL'));
    }

    public function testWorkshopDetailHasPartsNoteAndNextOrder(): void
    {
        $later = $this->todayOrder([[$this->bread, 1]], 'new', ['window_start' => '09:00:00', 'window_end' => '11:00:00', 'note' => 'Bez sezamu – alergie']);
        $this->todayOrder([[$this->bread, 1]], 'cancelled');
        $detail = $this->asDevice(fn(): array => $this->getJson('/api/v1/workshop/orders/' . $this->order)['order']);
        self::assertSame([$later, 'waiting', true], [$detail['nextOrderId'], $detail['group'], $detail['large']], '32 pieces ≥ 20 = large');
        self::assertArrayNotHasKey('customer', $detail);

        $next = $this->asDevice(fn(): array => $this->getJson('/api/v1/workshop/orders/' . $later)['order']);
        self::assertSame(['Bez sezamu – alergie', true, null], [$next['note'], $next['hasNote'], $next['nextOrderId']]);

        $waiting = $this->asDevice(fn(): array => $this->getJson('/api/v1/workshop/orders?filter=waiting'));
        self::assertSame(['all' => 2, 'in_production' => 0, 'waiting' => 2, 'done' => 0], $waiting['counts'], 'cancelled orders are not listed');
        $this->asDevice(function (): void {
            $this->getJson('/api/v1/workshop/orders?filter=bogus', 422);
            $this->getJson('/api/v1/workshop/orders?date=2026-12-30', 422);
        });
    }
}
