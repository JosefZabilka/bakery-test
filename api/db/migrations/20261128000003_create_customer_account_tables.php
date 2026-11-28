<?php

declare(strict_types=1);

use Phinx\Migration\AbstractMigration;

/**
 * Phase 3: customer accounts (one per customers row, matched by e-mail), their
 * sessions, e-mail verification tokens and the delivery address (used by phase 6).
 * blocked_at/closed_at are set by phase 4 (Zákazníci); phase 3 already refuses them.
 * Customer password resets reuse password_resets with purpose 'customer'.
 */
final class CreateCustomerAccountTables extends AbstractMigration
{
    public function up(): void
    {
        $opts = ['signed' => false, 'collation' => 'utf8mb4_czech_ci'];

        $this->table('customer_accounts', $opts)
            ->addColumn('customer_id', 'integer', ['signed' => false])
            ->addColumn('email', 'string', ['limit' => 190, 'comment' => 'Login e-mail, lower case'])
            ->addColumn('password_hash', 'string', ['limit' => 255, 'null' => true, 'comment' => 'NULL after anonymisation'])
            ->addColumn('email_verified_at', 'datetime', ['null' => true])
            ->addColumn('last_login_at', 'datetime', ['null' => true])
            ->addColumn('blocked_at', 'datetime', ['null' => true])
            ->addColumn('blocked_by', 'integer', ['signed' => false, 'null' => true])
            ->addColumn('closed_at', 'datetime', ['null' => true])
            ->addColumn('created_at', 'datetime')
            ->addColumn('updated_at', 'datetime', ['null' => true])
            ->addIndex(['email'], ['unique' => true])
            ->addIndex(['customer_id'], ['unique' => true])
            ->addIndex(['blocked_at', 'closed_at'])
            ->addForeignKey('customer_id', 'customers', 'id', ['delete' => 'RESTRICT'])
            ->addForeignKey('blocked_by', 'staff_users', 'id', ['delete' => 'SET_NULL'])
            ->create();

        $this->table('customer_sessions', $opts)
            ->addColumn('account_id', 'integer', ['signed' => false])
            ->addColumn('token_hash', 'char', ['limit' => 64, 'comment' => 'sha256 of the cookie token'])
            ->addColumn('ip', 'string', ['limit' => 45, 'null' => true])
            ->addColumn('user_agent', 'string', ['limit' => 255, 'null' => true])
            ->addColumn('created_at', 'datetime')
            ->addColumn('last_seen_at', 'datetime')
            ->addColumn('expires_at', 'datetime')
            ->addIndex(['token_hash'], ['unique' => true])
            ->addIndex(['account_id'])
            ->addIndex(['expires_at'])
            ->addForeignKey('account_id', 'customer_accounts', 'id', ['delete' => 'CASCADE'])
            ->create();

        $this->table('email_verifications', $opts)
            ->addColumn('account_id', 'integer', ['signed' => false])
            ->addColumn('email', 'string', ['limit' => 190, 'comment' => 'The address the link verifies'])
            ->addColumn('token_hash', 'char', ['limit' => 64])
            ->addColumn('created_at', 'datetime')
            ->addColumn('expires_at', 'datetime')
            ->addColumn('used_at', 'datetime', ['null' => true])
            ->addIndex(['token_hash'], ['unique' => true])
            ->addIndex(['account_id', 'created_at'])
            ->addForeignKey('account_id', 'customer_accounts', 'id', ['delete' => 'CASCADE'])
            ->create();

        $this->table('customer_addresses', $opts)
            ->addColumn('account_id', 'integer', ['signed' => false])
            ->addColumn('street', 'string', ['limit' => 160])
            ->addColumn('city', 'string', ['limit' => 80])
            ->addColumn('postcode', 'string', ['limit' => 6, 'comment' => '5 digits'])
            ->addColumn('note', 'string', ['limit' => 300, 'null' => true])
            ->addColumn('is_default', 'boolean', ['default' => true])
            ->addColumn('created_at', 'datetime')
            ->addColumn('updated_at', 'datetime', ['null' => true])
            ->addIndex(['account_id', 'is_default'])
            ->addForeignKey('account_id', 'customer_accounts', 'id', ['delete' => 'CASCADE'])
            ->create();

        // Profile lists match reservations by the account's customer or by the order's e-mail (Q11).
        $this->table('reservations')->addIndex(['customer_email', 'pickup_date'])->update();
        $this->table('password_resets')
            ->changeColumn('subject_id', 'integer', ['signed' => false, 'comment' => 'staff_users.id or customer_accounts.id by purpose'])
            ->update();
    }

    public function down(): void
    {
        $this->table('password_resets')
            ->changeColumn('subject_id', 'integer', ['signed' => false, 'comment' => 'staff_users.id or customers.id by purpose'])
            ->update();
        $this->table('reservations')->removeIndex(['customer_email', 'pickup_date'])->update();
        foreach (['customer_addresses', 'email_verifications', 'customer_sessions', 'customer_accounts'] as $table) {
            $this->table($table)->drop()->save();
        }
    }
}
