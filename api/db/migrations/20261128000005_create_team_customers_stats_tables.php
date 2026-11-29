<?php

declare(strict_types=1);

use Bakery\Support\JsonColumns;
use Phinx\Migration\AbstractMigration;

/**
 * Phase 4: staff invitations, the shared workshop device (PIN) and its baker list,
 * Zákazníci (staff note, anonymisation), Statistiky (fulfilment + indexes) and the
 * export jobs shared by the GDPR export and the stats export.
 */
final class CreateTeamCustomersStatsTables extends AbstractMigration
{
    use JsonColumns;

    public function up(): void
    {
        $opts = ['signed' => false, 'collation' => 'utf8mb4_czech_ci'];

        $this->table('staff_invitations', $opts)
            ->addColumn('staff_user_id', 'integer', ['signed' => false, 'comment' => 'The invited (status invited) staff_users row'])
            ->addColumn('token_hash', 'char', ['limit' => 64])
            ->addColumn('invited_by', 'integer', ['signed' => false, 'null' => true])
            ->addColumn('created_at', 'datetime')
            ->addColumn('expires_at', 'datetime')
            ->addColumn('accepted_at', 'datetime', ['null' => true])
            ->addColumn('revoked_at', 'datetime', ['null' => true, 'comment' => 'A newer invitation or a block replaced it'])
            ->addIndex(['token_hash'], ['unique' => true])
            ->addIndex(['staff_user_id', 'created_at'])
            ->addForeignKey('staff_user_id', 'staff_users', 'id', ['delete' => 'CASCADE'])
            ->addForeignKey('invited_by', 'staff_users', 'id', ['delete' => 'SET_NULL'])
            ->create();

        $this->table('staff_users')
            ->addColumn('blocked_at', 'datetime', ['null' => true, 'after' => 'status'])
            ->addColumn('blocked_by', 'integer', ['signed' => false, 'null' => true, 'after' => 'blocked_at'])
            ->update();

        $this->table('workshop_devices', $opts)
            ->addColumn('name', 'string', ['limit' => 64])
            ->addColumn('pin_hash', 'string', ['limit' => 255, 'null' => true, 'comment' => 'password_hash of the 4-digit PIN; NULL = not set'])
            ->addColumn('failed_attempts', 'integer', ['default' => 0])
            ->addColumn('locked_until', 'datetime', ['null' => true])
            ->addColumn('pin_changed_at', 'datetime', ['null' => true])
            ->addColumn('pin_changed_by', 'integer', ['signed' => false, 'null' => true])
            ->addColumn('created_at', 'datetime')
            ->addForeignKey('pin_changed_by', 'staff_users', 'id', ['delete' => 'SET_NULL'])
            ->create();

        $this->table('bakers', $opts)
            ->addColumn('name', 'string', ['limit' => 80])
            ->addColumn('staff_user_id', 'integer', ['signed' => false, 'null' => true, 'comment' => 'Set for users with role Pekař; NULL = free name'])
            ->addColumn('sort', 'integer', ['default' => 0])
            ->addColumn('created_at', 'datetime')
            ->addIndex(['staff_user_id'], ['unique' => true])
            ->addForeignKey('staff_user_id', 'staff_users', 'id', ['delete' => 'CASCADE'])
            ->create();

        $this->table('customers')
            ->addColumn('staff_note', 'string', ['limit' => 1000, 'null' => true, 'comment' => 'Poznámka pro prodejnu, never shown on the web'])
            ->addColumn('anonymised_at', 'datetime', ['null' => true])
            ->addColumn('anonymised_by', 'integer', ['signed' => false, 'null' => true])
            ->addIndex(['name'])
            ->update();

        $this->table('reservations')
            ->addColumn('fulfilment', 'enum', ['values' => ['pickup', 'delivery'], 'default' => 'pickup', 'after' => 'channel'])
            ->addIndex(['customer_id', 'status', 'created_at'])
            ->addIndex(['fulfilment', 'pickup_date'])
            ->update();

        $this->table('reservation_items')->addIndex(['product_id', 'reservation_id'])->update();

        $this->table('export_jobs', $opts)
            ->addColumn('type', 'enum', ['values' => ['customer_gdpr', 'orders']])
            ->addColumn('params_json', ...$this->json())
            ->addColumn('format', 'enum', ['values' => ['zip', 'xlsx', 'csv']])
            ->addColumn('status', 'enum', ['values' => ['queued', 'running', 'done', 'failed'], 'default' => 'queued'])
            ->addColumn('progress', 'integer', ['limit' => \Phinx\Db\Adapter\MysqlAdapter::INT_TINY, 'signed' => false, 'default' => 0])
            ->addColumn('file_path', 'string', ['limit' => 255, 'null' => true, 'comment' => 'Name inside EXPORT_DIR (outside the web root)'])
            ->addColumn('file_name', 'string', ['limit' => 120, 'null' => true, 'comment' => 'Download name'])
            ->addColumn('file_size', 'integer', ['signed' => false, 'null' => true])
            ->addColumn('error', 'string', ['limit' => 300, 'null' => true])
            ->addColumn('requested_by', 'integer', ['signed' => false])
            ->addColumn('created_at', 'datetime')
            ->addColumn('started_at', 'datetime', ['null' => true])
            ->addColumn('finished_at', 'datetime', ['null' => true])
            ->addColumn('expires_at', 'datetime', ['null' => true])
            ->addIndex(['status', 'created_at'])
            ->addIndex(['requested_by', 'created_at'])
            ->addForeignKey('requested_by', 'staff_users', 'id', ['delete' => 'CASCADE'])
            ->create();
    }

    public function down(): void
    {
        $this->table('export_jobs')->drop()->save();
        $this->table('reservation_items')->removeIndex(['product_id', 'reservation_id'])->update();
        $this->table('reservations')
            ->removeIndex(['fulfilment', 'pickup_date'])
            ->removeIndex(['customer_id', 'status', 'created_at'])
            ->removeColumn('fulfilment')
            ->update();
        $this->table('customers')
            ->removeIndex(['name'])
            ->removeColumn('staff_note')
            ->removeColumn('anonymised_at')
            ->removeColumn('anonymised_by')
            ->update();
        $this->table('bakers')->drop()->save();
        $this->table('workshop_devices')->drop()->save();
        $this->table('staff_users')->removeColumn('blocked_at')->removeColumn('blocked_by')->update();
        $this->table('staff_invitations')->drop()->save();
    }
}
