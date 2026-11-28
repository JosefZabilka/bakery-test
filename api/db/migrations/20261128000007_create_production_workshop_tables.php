<?php

declare(strict_types=1);

use Phinx\Migration\AbstractMigration;

/**
 * Phase 5: production progress, large orders split into parts and the workshop app.
 *
 * - reservations.status gains in_production (Ve výrobě, first tick) and ready (Připravená,
 *   every item packed). Nevyzvednutá is status cancelled + cancel_source no_show (stats count
 *   it as a cancellation already). New enum values are appended, so the ALTER is instant.
 * - reservation_items: part, progress status, who/when, and a content version bumped when
 *   staff change the quantity (a queued workshop tick against an older version is a conflict).
 *   The unique (reservation_id, product_id) goes: splitting one line into two parts (Q16)
 *   gives two rows of the same product.
 * - item_progress_events: every tick, with the device's client_event_id (unique) so an
 *   offline queue can be replayed any number of times.
 * - workshop_sessions: the shared device's PIN session (separate from staff sessions).
 */
final class CreateProductionWorkshopTables extends AbstractMigration
{
    public function up(): void
    {
        $opts = ['signed' => false, 'collation' => 'utf8mb4_czech_ci'];

        $this->execute("ALTER TABLE reservations MODIFY status ENUM('new', 'confirmed', 'picked_up', 'cancelled', 'in_production', 'ready') NOT NULL DEFAULT 'new'");

        $this->table('order_parts', $opts)
            ->addColumn('reservation_id', 'integer', ['signed' => false])
            ->addColumn('name', 'string', ['limit' => 60])
            ->addColumn('due_time', 'time', ['null' => true, 'comment' => 'When the part must be ready (Prague time, pickup day)'])
            ->addColumn('baker_id', 'integer', ['signed' => false, 'null' => true])
            ->addColumn('sort', 'integer', ['default' => 0])
            ->addColumn('created_at', 'datetime')
            ->addColumn('updated_at', 'datetime', ['null' => true])
            ->addIndex(['reservation_id', 'sort'])
            ->addForeignKey('reservation_id', 'reservations', 'id', ['delete' => 'CASCADE'])
            ->addForeignKey('baker_id', 'bakers', 'id', ['delete' => 'SET_NULL'])
            ->create();

        // A plain index on reservation_id first: the FK needs one once the unique index goes.
        $this->table('reservation_items')
            ->addColumn('part_id', 'integer', ['signed' => false, 'null' => true, 'after' => 'qty'])
            ->addColumn('progress_status', 'enum', ['values' => ['to_bake', 'baked', 'packed'], 'default' => 'to_bake', 'after' => 'part_id'])
            ->addColumn('done_by', 'integer', ['signed' => false, 'null' => true, 'after' => 'progress_status', 'comment' => 'bakers.id of the last step'])
            ->addColumn('done_by_name', 'string', ['limit' => 80, 'null' => true, 'after' => 'done_by', 'comment' => 'Snapshot, the baker list can change'])
            ->addColumn('done_at', 'datetime', ['null' => true, 'after' => 'done_by_name'])
            ->addColumn('version', 'integer', ['signed' => false, 'default' => 1, 'after' => 'done_at', 'comment' => 'Bumped when staff change qty; ticks carry the version they saw'])
            ->addForeignKey('part_id', 'order_parts', 'id', ['delete' => 'SET_NULL'])
            ->addForeignKey('done_by', 'bakers', 'id', ['delete' => 'SET_NULL'])
            ->update();
        $this->table('reservation_items')->addIndex(['reservation_id', 'part_id'], ['name' => 'reservation_items_reservation_part'])->update();
        $this->table('reservation_items')->removeIndex(['reservation_id', 'product_id'])->update();

        $this->table('item_progress_events', $opts)
            ->addColumn('item_id', 'integer', ['signed' => false, 'comment' => 'reservation_items.id as sent (no FK: the row may be gone)'])
            ->addColumn('reservation_id', 'integer', ['signed' => false, 'null' => true])
            ->addColumn('action', 'string', ['limit' => 16, 'comment' => 'baked, packed, undo, set'])
            ->addColumn('from_status', 'string', ['limit' => 16, 'null' => true])
            ->addColumn('to_status', 'string', ['limit' => 16, 'null' => true])
            ->addColumn('applied', 'boolean', ['default' => false, 'comment' => '1 = changed the item'])
            ->addColumn('result', 'enum', ['values' => ['ok', 'conflict']])
            ->addColumn('conflict', 'string', ['limit' => 32, 'null' => true, 'comment' => 'qty_changed, item_removed, order_closed'])
            ->addColumn('item_version', 'integer', ['signed' => false, 'null' => true, 'comment' => 'Item version when applied'])
            ->addColumn('expected_version', 'integer', ['signed' => false, 'null' => true])
            ->addColumn('baker_id', 'integer', ['signed' => false, 'null' => true])
            ->addColumn('baker_name', 'string', ['limit' => 80, 'null' => true])
            ->addColumn('device_id', 'integer', ['signed' => false, 'null' => true])
            ->addColumn('staff_user_id', 'integer', ['signed' => false, 'null' => true])
            ->addColumn('client_event_id', 'string', ['limit' => 64, 'null' => true])
            ->addColumn('client_time', 'datetime', ['null' => true])
            ->addColumn('server_time', 'datetime')
            ->addColumn('reverted_at', 'datetime', ['null' => true, 'comment' => 'An undo reverted this event'])
            ->addIndex(['client_event_id'], ['unique' => true])
            ->addIndex(['item_id', 'id'])
            ->addIndex(['reservation_id'])
            ->addForeignKey('reservation_id', 'reservations', 'id', ['delete' => 'CASCADE'])
            ->addForeignKey('baker_id', 'bakers', 'id', ['delete' => 'SET_NULL'])
            ->addForeignKey('device_id', 'workshop_devices', 'id', ['delete' => 'SET_NULL'])
            ->addForeignKey('staff_user_id', 'staff_users', 'id', ['delete' => 'SET_NULL'])
            ->create();

        $this->table('workshop_sessions', $opts)
            ->addColumn('device_id', 'integer', ['signed' => false])
            ->addColumn('token_hash', 'char', ['limit' => 64])
            ->addColumn('csrf_hash', 'char', ['limit' => 64])
            ->addColumn('ip', 'string', ['limit' => 45])
            ->addColumn('user_agent', 'string', ['limit' => 255])
            ->addColumn('created_at', 'datetime')
            ->addColumn('last_seen_at', 'datetime')
            ->addColumn('expires_at', 'datetime')
            ->addIndex(['token_hash'], ['unique' => true])
            ->addIndex(['expires_at'])
            ->addForeignKey('device_id', 'workshop_devices', 'id', ['delete' => 'CASCADE'])
            ->create();
    }

    public function down(): void
    {
        $this->table('workshop_sessions')->drop()->save();
        $this->table('item_progress_events')->drop()->save();
        // Rows created by splitting a line would break the unique index: merge them back.
        $this->execute('UPDATE reservation_items ri JOIN (SELECT reservation_id, product_id, MIN(id) AS keep_id, SUM(qty) AS qty
                FROM reservation_items GROUP BY reservation_id, product_id HAVING COUNT(*) > 1) d ON d.keep_id = ri.id SET ri.qty = d.qty');
        $this->execute('DELETE ri FROM reservation_items ri JOIN (SELECT reservation_id, product_id, MIN(id) AS keep_id
                FROM reservation_items GROUP BY reservation_id, product_id HAVING COUNT(*) > 1) d
                ON d.reservation_id = ri.reservation_id AND d.product_id = ri.product_id AND ri.id <> d.keep_id');
        $this->table('reservation_items')->addIndex(['reservation_id', 'product_id'], ['unique' => true])->update();
        $this->table('reservation_items')
            ->dropForeignKey('part_id')
            ->dropForeignKey('done_by')
            ->update();
        $this->table('reservation_items')
            ->removeIndexByName('reservation_items_reservation_part')
            ->removeColumn('part_id')
            ->removeColumn('progress_status')
            ->removeColumn('done_by')
            ->removeColumn('done_by_name')
            ->removeColumn('done_at')
            ->removeColumn('version')
            ->update();
        $this->table('order_parts')->drop()->save();
        $this->execute("UPDATE reservations SET status = 'confirmed' WHERE status IN ('in_production', 'ready')");
        $this->execute("ALTER TABLE reservations MODIFY status ENUM('new', 'confirmed', 'picked_up', 'cancelled') NOT NULL DEFAULT 'new'");
    }
}
