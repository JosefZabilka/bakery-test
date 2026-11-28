<?php

declare(strict_types=1);

use Phinx\Migration\AbstractMigration;

/**
 * Goal #32 settings layer: publishable site keys for websites on other domains, a daily
 * per-origin traffic tally for «Propojení s webem › Stav propojení», and the move of the
 * old sender/address keys to the registry's names (old keys stay for older code).
 */
final class CreateSiteKeysWebTraffic extends AbstractMigration
{
    public function up(): void
    {
        $opts = ['signed' => false, 'collation' => 'utf8mb4_czech_ci'];

        $this->table('site_keys', $opts)
            ->addColumn('name', 'string', ['limit' => 80])
            ->addColumn('kind', 'enum', ['values' => ['live', 'test']])
            ->addColumn('key_hash', 'char', ['limit' => 64, 'comment' => 'sha256 of the full pk_… key; the key itself is shown once'])
            ->addColumn('last4', 'char', ['limit' => 4])
            ->addColumn('created_by', 'integer', ['signed' => false, 'null' => true])
            ->addColumn('created_at', 'datetime')
            ->addColumn('last_used_at', 'datetime', ['null' => true])
            ->addColumn('last_origin', 'string', ['limit' => 120, 'null' => true])
            ->addColumn('revoked_at', 'datetime', ['null' => true])
            ->addColumn('revoked_by', 'integer', ['signed' => false, 'null' => true])
            ->addIndex(['key_hash'], ['unique' => true])
            ->addForeignKey('created_by', 'staff_users', 'id', ['delete' => 'SET_NULL'])
            ->addForeignKey('revoked_by', 'staff_users', 'id', ['delete' => 'SET_NULL'])
            ->create();

        $this->table('web_traffic', $opts + ['id' => false, 'primary_key' => ['day', 'origin']])
            ->addColumn('day', 'date', ['comment' => 'Local (APP_TZ) day'])
            ->addColumn('origin', 'string', ['limit' => 120])
            ->addColumn('accepted', 'integer', ['signed' => false, 'default' => 0])
            ->addColumn('rejected', 'integer', ['signed' => false, 'default' => 0])
            ->addColumn('reservations', 'integer', ['signed' => false, 'default' => 0])
            ->addColumn('site_key_id', 'integer', ['signed' => false, 'null' => true, 'comment' => 'Last valid key seen from this origin that day'])
            ->addColumn('last_at', 'datetime')
            ->addColumn('last_key_at', 'datetime', ['null' => true, 'comment' => 'Last request with a valid site key'])
            ->addIndex(['origin', 'last_key_at'])
            ->addForeignKey('site_key_id', 'site_keys', 'id', ['delete' => 'SET_NULL'])
            ->create();

        // Existing installs: copy the phase 0 keys to the registry names (no-op on a clean DB).
        foreach (['sender_email' => 'mail_from_email', 'sender_name' => 'mail_from_name', 'address' => 'address_street'] as $old => $new) {
            $this->execute("INSERT IGNORE INTO settings (`key`, `value`, updated_at) SELECT '{$new}', `value`, updated_at FROM settings WHERE `key` = '{$old}'");
        }
    }

    public function down(): void
    {
        $this->table('web_traffic')->drop()->save();
        $this->table('site_keys')->drop()->save();
        $this->execute("DELETE FROM settings WHERE `key` IN ('mail_from_email', 'mail_from_name', 'address_street')");
    }
}
