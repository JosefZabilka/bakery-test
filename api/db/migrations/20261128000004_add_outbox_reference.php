<?php

declare(strict_types=1);

use Phinx\Migration\AbstractMigration;

/**
 * Phase 3 (E08): an outbox row can point at the business record it belongs to and can be
 * withdrawn before it is due. E08 Děkujeme waits out the 15 min undo of «Vydat»; an undo
 * marks it 'cancelled' so the worker never sends it.
 */
final class AddOutboxReference extends AbstractMigration
{
    public function up(): void
    {
        $this->table('email_outbox')
            ->addColumn('ref', 'string', ['limit' => 64, 'null' => true, 'after' => 'template', 'comment' => 'e.g. reservation:123'])
            ->changeColumn('status', 'enum', ['values' => ['pending', 'sending', 'sent', 'failed', 'cancelled'], 'default' => 'pending'])
            ->addIndex(['ref', 'template'])
            ->update();
    }

    public function down(): void
    {
        $this->execute("DELETE FROM email_outbox WHERE status = 'cancelled'");
        $this->table('email_outbox')
            ->removeIndex(['ref', 'template'])
            ->removeColumn('ref')
            ->changeColumn('status', 'enum', ['values' => ['pending', 'sending', 'sent', 'failed'], 'default' => 'pending'])
            ->update();
    }
}
