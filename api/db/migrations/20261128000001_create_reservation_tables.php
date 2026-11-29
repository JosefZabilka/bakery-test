<?php

declare(strict_types=1);

use Bakery\Support\JsonColumns;
use Phinx\Db\Adapter\MysqlAdapter;
use Phinx\Migration\AbstractMigration;

/**
 * Phase 1: customers, reservations with items and status history, daily product
 * limits, walk-in estimates, idempotency keys and rate-limit hits. Pickup windows get
 * a soft delete (reservations keep pointing at the window they were made for).
 * Stock is never stored: remaining = limit − active reserved pieces, computed under
 * row locks (see Reservations\StockGuard).
 */
final class CreateReservationTables extends AbstractMigration
{
    use JsonColumns;

    public function up(): void
    {
        $opts = ['signed' => false, 'collation' => 'utf8mb4_czech_ci'];

        $this->table('pickup_windows')
            ->removeIndex(['weekday', 'start_time'])
            ->addColumn('deleted_at', 'datetime', ['null' => true])
            ->addIndex(['weekday', 'deleted_at', 'start_time'])
            ->update();

        $this->table('products')
            ->addColumn('photo_variants', ...$this->json(['null' => true, 'after' => 'photo_path', 'comment' => 'Uploaded photo files by format and width']))
            ->update();

        $this->table('product_day_limits', $opts + ['id' => false, 'primary_key' => ['product_id', 'date']])
            ->addColumn('product_id', 'integer', ['signed' => false])
            ->addColumn('date', 'date')
            ->addColumn('daily_limit', 'integer', ['null' => true, 'comment' => 'NULL = no limit that day'])
            ->addColumn('updated_at', 'datetime')
            ->addIndex(['date'])
            ->addForeignKey('product_id', 'products', 'id', ['delete' => 'CASCADE'])
            ->create();

        $this->table('customers', $opts)
            ->addColumn('name', 'string', ['limit' => 120])
            ->addColumn('email', 'string', ['limit' => 190, 'null' => true])
            ->addColumn('phone', 'string', ['limit' => 32, 'null' => true, 'comment' => 'Normalised +420…'])
            ->addColumn('created_at', 'datetime')
            ->addColumn('updated_at', 'datetime', ['null' => true])
            ->addIndex(['email'])
            ->addIndex(['phone'])
            ->create();

        $this->table('reservations', $opts)
            ->addColumn('number', 'integer', ['signed' => false, 'null' => true, 'comment' => 'Public order number, id + 2400'])
            ->addColumn('customer_id', 'integer', ['signed' => false])
            ->addColumn('customer_name', 'string', ['limit' => 120])
            ->addColumn('customer_email', 'string', ['limit' => 190, 'null' => true, 'comment' => 'Snapshot; the signed link is bound to it'])
            ->addColumn('customer_phone', 'string', ['limit' => 32, 'null' => true])
            ->addColumn('channel', 'enum', ['values' => ['web', 'phone']])
            ->addColumn('pickup_date', 'date')
            ->addColumn('window_id', 'integer', ['signed' => false])
            ->addColumn('window_start', 'time')
            ->addColumn('window_end', 'time')
            ->addColumn('status', 'enum', ['values' => ['new', 'confirmed', 'picked_up', 'cancelled'], 'default' => 'new'])
            ->addColumn('total_czk', 'integer')
            ->addColumn('item_count', 'integer')
            ->addColumn('note', 'string', ['limit' => 500, 'null' => true])
            ->addColumn('created_by', 'integer', ['signed' => false, 'null' => true, 'comment' => 'staff_users.id for phone reservations'])
            ->addColumn('cancel_until', 'datetime', ['null' => true, 'comment' => 'UTC; NULL = self-cancel off for this order'])
            ->addColumn('cancelled_at', 'datetime', ['null' => true])
            ->addColumn('cancel_reason', 'string', ['limit' => 300, 'null' => true])
            ->addColumn('cancel_source', 'enum', ['values' => ['customer', 'staff', 'no_show'], 'null' => true])
            ->addColumn('cancelled_by', 'integer', ['signed' => false, 'null' => true])
            ->addColumn('created_at', 'datetime')
            ->addColumn('updated_at', 'datetime', ['null' => true])
            ->addIndex(['number'], ['unique' => true])
            ->addIndex(['pickup_date', 'status'])
            ->addIndex(['pickup_date', 'window_id', 'status'])
            ->addIndex(['customer_id'])
            ->addForeignKey('customer_id', 'customers', 'id', ['delete' => 'RESTRICT'])
            ->addForeignKey('window_id', 'pickup_windows', 'id', ['delete' => 'RESTRICT'])
            ->addForeignKey('created_by', 'staff_users', 'id', ['delete' => 'SET_NULL'])
            ->addForeignKey('cancelled_by', 'staff_users', 'id', ['delete' => 'SET_NULL'])
            ->create();

        $this->table('reservation_items', $opts)
            ->addColumn('reservation_id', 'integer', ['signed' => false])
            ->addColumn('product_id', 'integer', ['signed' => false])
            ->addColumn('product_name_snapshot', 'string', ['limit' => 120])
            ->addColumn('unit_price_snapshot', 'integer')
            ->addColumn('qty', 'integer')
            ->addIndex(['reservation_id', 'product_id'], ['unique' => true])
            ->addIndex(['product_id'])
            ->addForeignKey('reservation_id', 'reservations', 'id', ['delete' => 'CASCADE'])
            ->addForeignKey('product_id', 'products', 'id', ['delete' => 'RESTRICT'])
            ->create();

        $this->table('reservation_status_history', $opts)
            ->addColumn('reservation_id', 'integer', ['signed' => false])
            ->addColumn('from_status', 'string', ['limit' => 16, 'null' => true])
            ->addColumn('to_status', 'string', ['limit' => 16])
            ->addColumn('action', 'string', ['limit' => 32, 'comment' => 'create, confirm, hand_over, cancel, restore, undo, edit'])
            ->addColumn('actor', 'enum', ['values' => ['staff', 'customer', 'system']])
            ->addColumn('staff_user_id', 'integer', ['signed' => false, 'null' => true])
            ->addColumn('note', 'string', ['limit' => 300, 'null' => true])
            ->addColumn('created_at', 'datetime')
            ->addIndex(['reservation_id', 'id'])
            ->addForeignKey('reservation_id', 'reservations', 'id', ['delete' => 'CASCADE'])
            ->addForeignKey('staff_user_id', 'staff_users', 'id', ['delete' => 'SET_NULL'])
            ->create();

        $this->table('production_estimates', $opts + ['id' => false, 'primary_key' => ['date', 'product_id']])
            ->addColumn('date', 'date')
            ->addColumn('product_id', 'integer', ['signed' => false])
            ->addColumn('qty', 'integer')
            ->addColumn('updated_at', 'datetime')
            ->addForeignKey('product_id', 'products', 'id', ['delete' => 'CASCADE'])
            ->create();

        $this->table('idempotency_keys', $opts + ['id' => false, 'primary_key' => ['key_hash']])
            ->addColumn('key_hash', 'char', ['limit' => 64])
            ->addColumn('scope', 'string', ['limit' => 32])
            ->addColumn('request_hash', 'char', ['limit' => 64])
            ->addColumn('response_status', 'integer', ['limit' => MysqlAdapter::INT_SMALL, 'null' => true])
            ->addColumn('response_body', 'text', ['null' => true])
            ->addColumn('created_at', 'datetime')
            ->addIndex(['created_at'])
            ->create();

        $this->table('rate_limit_hits', $opts)
            ->addColumn('bucket', 'string', ['limit' => 190])
            ->addColumn('created_at', 'datetime')
            ->addIndex(['bucket', 'created_at'])
            ->create();
    }

    public function down(): void
    {
        foreach (['rate_limit_hits', 'idempotency_keys', 'production_estimates', 'reservation_status_history',
            'reservation_items', 'reservations', 'customers', 'product_day_limits'] as $table) {
            $this->table($table)->drop()->save();
        }
        $this->table('products')->removeColumn('photo_variants')->update();
        $this->table('pickup_windows')
            ->removeIndex(['weekday', 'deleted_at', 'start_time'])
            ->removeColumn('deleted_at')
            ->addIndex(['weekday', 'start_time'], ['unique' => true])
            ->update();
    }
}
