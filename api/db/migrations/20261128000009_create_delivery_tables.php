<?php

declare(strict_types=1);

use Phinx\Migration\AbstractMigration;

/**
 * Phase 6 delivery requests: 1-hour delivery slots with capacity (Q19), the delivery area as
 * an admin-edited list of postcodes/streets with their distance (Q18, no geocoding) and one
 * request per delivery reservation. The rules (minimum, fee, deadline, pause…) are settings
 * keys `delivery_*`. A delivery reservation has no pickup window: window_id is NULL and
 * window_start/end hold the delivery slot.
 */
final class CreateDeliveryTables extends AbstractMigration
{
    public function up(): void
    {
        $opts = ['signed' => false, 'collation' => 'utf8mb4_czech_ci'];
        $this->table('reservations')->changeColumn('window_id', 'integer', ['signed' => false, 'null' => true])->update();

        $this->table('delivery_slots', $opts)
            ->addColumn('weekday', 'integer', ['limit' => 1, 'signed' => false, 'comment' => '1 = Monday … 7 = Sunday'])
            ->addColumn('start_time', 'time')
            ->addColumn('end_time', 'time')
            ->addColumn('capacity', 'integer', ['limit' => 5, 'signed' => false])
            ->addColumn('deleted_at', 'datetime', ['null' => true, 'comment' => 'Soft delete: requests keep their slot'])
            ->addIndex(['weekday', 'start_time'])
            ->create();

        $this->table('delivery_zones', $opts)
            ->addColumn('postcode', 'char', ['limit' => 5])
            ->addColumn('street', 'string', ['limit' => 160, 'null' => true, 'comment' => 'NULL = the whole postcode'])
            ->addColumn('city', 'string', ['limit' => 80])
            ->addColumn('distance_km', 'decimal', ['precision' => 4, 'scale' => 1, 'comment' => 'From the shop, entered by the owner'])
            ->addColumn('created_at', 'datetime')
            ->addIndex(['postcode'])
            ->create();

        $this->table('delivery_requests', $opts)
            ->addColumn('reservation_id', 'integer', ['signed' => false])
            ->addColumn('street', 'string', ['limit' => 160])
            ->addColumn('city', 'string', ['limit' => 80])
            ->addColumn('postcode', 'char', ['limit' => 5])
            ->addColumn('zone_id', 'integer', ['signed' => false, 'null' => true])
            ->addColumn('distance_km', 'decimal', ['precision' => 4, 'scale' => 1, 'null' => true])
            ->addColumn('note', 'string', ['limit' => 300, 'null' => true, 'comment' => 'For the driver'])
            ->addColumn('slot_id', 'integer', ['signed' => false, 'null' => true])
            ->addColumn('delivery_date', 'date')
            ->addColumn('slot_start', 'time')
            ->addColumn('slot_end', 'time')
            ->addColumn('fee_czk', 'integer')
            ->addColumn('status', 'enum', ['values' => ['pending', 'accepted', 'declined'], 'default' => 'pending'])
            ->addColumn('decided_by', 'integer', ['signed' => false, 'null' => true])
            ->addColumn('decided_at', 'datetime', ['null' => true])
            ->addColumn('decline_reason', 'string', ['limit' => 300, 'null' => true])
            ->addColumn('dispatched_at', 'datetime', ['null' => true])
            ->addColumn('dispatched_by', 'integer', ['signed' => false, 'null' => true])
            ->addColumn('eta_from', 'datetime', ['null' => true, 'comment' => 'UTC'])
            ->addColumn('eta_to', 'datetime', ['null' => true, 'comment' => 'UTC'])
            ->addColumn('delivered_at', 'datetime', ['null' => true])
            ->addColumn('delivered_by', 'integer', ['signed' => false, 'null' => true])
            ->addColumn('created_at', 'datetime')
            ->addColumn('updated_at', 'datetime', ['null' => true])
            ->addIndex(['reservation_id'], ['unique' => true])
            ->addIndex(['status', 'delivery_date'])
            ->addIndex(['delivery_date', 'slot_id'])
            ->addForeignKey('reservation_id', 'reservations', 'id', ['delete' => 'CASCADE'])
            ->addForeignKey('zone_id', 'delivery_zones', 'id', ['delete' => 'SET_NULL'])
            ->addForeignKey('slot_id', 'delivery_slots', 'id', ['delete' => 'SET_NULL'])
            ->addForeignKey('decided_by', 'staff_users', 'id', ['delete' => 'SET_NULL'])
            ->addForeignKey('dispatched_by', 'staff_users', 'id', ['delete' => 'SET_NULL'])
            ->addForeignKey('delivered_by', 'staff_users', 'id', ['delete' => 'SET_NULL'])
            ->create();
    }

    public function down(): void
    {
        $this->table('delivery_requests')->drop()->save();
        $this->table('delivery_zones')->drop()->save();
        $this->table('delivery_slots')->drop()->save();
        // Delivery orders get the first pickup window of their weekday back before NOT NULL returns.
        $this->execute('UPDATE reservations r SET r.window_id = (SELECT MIN(w.id) FROM pickup_windows w WHERE w.weekday = WEEKDAY(r.pickup_date) + 1)
            WHERE r.window_id IS NULL');
        $this->execute('DELETE FROM reservations WHERE window_id IS NULL');
        $this->table('reservations')->changeColumn('window_id', 'integer', ['signed' => false, 'null' => false])->update();
    }
}
