<?php

declare(strict_types=1);

use Bakery\Support\JsonColumns;
use Phinx\Migration\AbstractMigration;

/**
 * Phase 0: e-mail outbox (written in the same transaction as the business change)
 * and its send log, key/value settings, and the audit log of staff changes.
 */
final class CreateMailSettingsAuditTables extends AbstractMigration
{
    use JsonColumns;

    public function change(): void
    {
        $opts = ['signed' => false, 'collation' => 'utf8mb4_czech_ci'];

        $this->table('email_outbox', $opts)
            ->addColumn('template', 'string', ['limit' => 64])
            ->addColumn('to_email', 'string', ['limit' => 190])
            ->addColumn('to_name', 'string', ['limit' => 120, 'null' => true])
            ->addColumn('subject', 'string', ['limit' => 255])
            ->addColumn('html_body', 'text', ['limit' => \Phinx\Db\Adapter\MysqlAdapter::TEXT_MEDIUM])
            ->addColumn('text_body', 'text')
            ->addColumn('status', 'enum', ['values' => ['pending', 'sending', 'sent', 'failed'], 'default' => 'pending'])
            ->addColumn('attempts', 'integer', ['default' => 0])
            ->addColumn('next_attempt_at', 'datetime')
            ->addColumn('last_error', 'string', ['limit' => 1000, 'null' => true])
            ->addColumn('created_at', 'datetime')
            ->addColumn('sent_at', 'datetime', ['null' => true])
            ->addIndex(['status', 'next_attempt_at'])
            ->create();

        $this->table('email_log', $opts)
            ->addColumn('outbox_id', 'integer', ['signed' => false])
            ->addColumn('attempt', 'integer')
            ->addColumn('result', 'enum', ['values' => ['sent', 'error']])
            ->addColumn('message', 'string', ['limit' => 1000, 'null' => true])
            ->addColumn('created_at', 'datetime')
            ->addIndex(['outbox_id'])
            ->addForeignKey('outbox_id', 'email_outbox', 'id', ['delete' => 'CASCADE'])
            ->create();

        $this->table('settings', $opts + ['id' => false, 'primary_key' => ['key']])
            ->addColumn('key', 'string', ['limit' => 64])
            ->addColumn('value', 'text')
            ->addColumn('updated_at', 'datetime', ['null' => true])
            ->create();

        $this->table('audit_log', $opts)
            ->addColumn('staff_user_id', 'integer', ['signed' => false, 'null' => true])
            ->addColumn('action', 'string', ['limit' => 64])
            ->addColumn('entity_type', 'string', ['limit' => 64])
            ->addColumn('entity_id', 'string', ['limit' => 64, 'null' => true])
            ->addColumn('before_json', ...$this->json(['null' => true]))
            ->addColumn('after_json', ...$this->json(['null' => true]))
            ->addColumn('ip', 'string', ['limit' => 45, 'null' => true])
            ->addColumn('created_at', 'datetime')
            ->addIndex(['entity_type', 'entity_id'])
            ->addIndex(['staff_user_id', 'created_at'])
            ->addForeignKey('staff_user_id', 'staff_users', 'id', ['delete' => 'SET_NULL'])
            ->create();
    }
}
