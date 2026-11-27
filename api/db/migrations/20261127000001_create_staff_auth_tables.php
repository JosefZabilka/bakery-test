<?php

declare(strict_types=1);

use Phinx\Migration\AbstractMigration;

/**
 * Phase 0: staff accounts, roles with their permission map, sessions,
 * login throttling and password-reset tokens.
 * All *_at columns hold UTC; business dates are Europe/Prague (see README).
 */
final class CreateStaffAuthTables extends AbstractMigration
{
    public function change(): void
    {
        $opts = ['signed' => false, 'collation' => 'utf8mb4_czech_ci'];

        $this->table('roles', $opts)
            ->addColumn('slug', 'string', ['limit' => 32])
            ->addColumn('name', 'string', ['limit' => 64])
            ->addColumn('locked', 'boolean', ['default' => false, 'comment' => 'Owner role: permissions cannot be edited'])
            ->addColumn('sort', 'integer', ['default' => 0])
            ->addIndex(['slug'], ['unique' => true])
            ->create();

        $this->table('role_permissions', $opts + ['id' => false, 'primary_key' => ['role_id', 'permission']])
            ->addColumn('role_id', 'integer', ['signed' => false])
            ->addColumn('permission', 'string', ['limit' => 64])
            ->addForeignKey('role_id', 'roles', 'id', ['delete' => 'CASCADE'])
            ->create();

        $this->table('staff_users', $opts)
            ->addColumn('email', 'string', ['limit' => 190])
            ->addColumn('name', 'string', ['limit' => 120])
            ->addColumn('password_hash', 'string', ['limit' => 255, 'null' => true])
            ->addColumn('role_id', 'integer', ['signed' => false])
            ->addColumn('status', 'enum', ['values' => ['active', 'invited', 'blocked'], 'default' => 'active'])
            ->addColumn('last_login_at', 'datetime', ['null' => true])
            ->addColumn('created_at', 'datetime', ['default' => 'CURRENT_TIMESTAMP'])
            ->addColumn('updated_at', 'datetime', ['null' => true])
            ->addIndex(['email'], ['unique' => true])
            ->addForeignKey('role_id', 'roles', 'id', ['delete' => 'RESTRICT'])
            ->create();

        $this->table('staff_sessions', $opts)
            ->addColumn('staff_user_id', 'integer', ['signed' => false])
            ->addColumn('token_hash', 'char', ['limit' => 64, 'comment' => 'sha256 of the cookie token'])
            ->addColumn('csrf_hash', 'char', ['limit' => 64])
            ->addColumn('remember', 'boolean', ['default' => false])
            ->addColumn('ip', 'string', ['limit' => 45, 'null' => true])
            ->addColumn('user_agent', 'string', ['limit' => 255, 'null' => true])
            ->addColumn('created_at', 'datetime')
            ->addColumn('last_seen_at', 'datetime')
            ->addColumn('expires_at', 'datetime')
            ->addIndex(['token_hash'], ['unique' => true])
            ->addIndex(['staff_user_id'])
            ->addIndex(['expires_at'])
            ->addForeignKey('staff_user_id', 'staff_users', 'id', ['delete' => 'CASCADE'])
            ->create();

        $this->table('login_attempts', $opts)
            ->addColumn('scope', 'enum', ['values' => ['staff', 'customer', 'workshop'], 'default' => 'staff'])
            ->addColumn('email', 'string', ['limit' => 190])
            ->addColumn('ip', 'string', ['limit' => 45])
            ->addColumn('success', 'boolean')
            ->addColumn('created_at', 'datetime')
            ->addIndex(['scope', 'email', 'created_at'])
            ->addIndex(['scope', 'ip', 'created_at'])
            ->create();

        $this->table('password_resets', $opts)
            ->addColumn('purpose', 'enum', ['values' => ['staff', 'customer']])
            ->addColumn('subject_id', 'integer', ['signed' => false, 'comment' => 'staff_users.id or customers.id by purpose'])
            ->addColumn('token_hash', 'char', ['limit' => 64])
            ->addColumn('requested_ip', 'string', ['limit' => 45, 'null' => true])
            ->addColumn('created_at', 'datetime')
            ->addColumn('expires_at', 'datetime')
            ->addColumn('used_at', 'datetime', ['null' => true])
            ->addIndex(['token_hash'], ['unique' => true])
            ->addIndex(['purpose', 'subject_id', 'created_at'])
            ->create();
    }
}
