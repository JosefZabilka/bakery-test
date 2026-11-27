<?php

declare(strict_types=1);

use Phinx\Migration\AbstractMigration;

/**
 * Phase 0 base for the mock seed (products, opening hours, pickup windows).
 * Phase 1 adds reservations, limits per day and the rest on top.
 */
final class CreateCatalogPickupTables extends AbstractMigration
{
    public function change(): void
    {
        $opts = ['signed' => false, 'collation' => 'utf8mb4_czech_ci'];

        $this->table('product_categories', $opts)
            ->addColumn('slug', 'string', ['limit' => 32])
            ->addColumn('name', 'string', ['limit' => 64])
            ->addColumn('sort', 'integer', ['default' => 0])
            ->addIndex(['slug'], ['unique' => true])
            ->create();

        $this->table('products', $opts)
            ->addColumn('category_id', 'integer', ['signed' => false])
            ->addColumn('name', 'string', ['limit' => 120])
            ->addColumn('slug', 'string', ['limit' => 140])
            ->addColumn('description', 'string', ['limit' => 500, 'null' => true])
            ->addColumn('weight_g', 'integer', ['null' => true])
            ->addColumn('price_czk', 'integer', ['comment' => 'Whole crowns per piece'])
            ->addColumn('default_daily_limit', 'integer', ['null' => true, 'comment' => 'NULL = no limit'])
            ->addColumn('visible_on_web', 'boolean', ['default' => true])
            ->addColumn('photo_path', 'string', ['limit' => 255, 'null' => true])
            ->addColumn('sort', 'integer', ['default' => 0])
            ->addColumn('created_at', 'datetime')
            ->addColumn('updated_at', 'datetime', ['null' => true])
            ->addColumn('deleted_at', 'datetime', ['null' => true])
            ->addIndex(['slug'], ['unique' => true])
            ->addIndex(['category_id', 'deleted_at', 'sort'])
            ->addForeignKey('category_id', 'product_categories', 'id', ['delete' => 'RESTRICT'])
            ->create();

        $this->table('product_baking_days', $opts + ['id' => false, 'primary_key' => ['product_id', 'weekday']])
            ->addColumn('product_id', 'integer', ['signed' => false])
            ->addColumn('weekday', 'integer', ['limit' => \Phinx\Db\Adapter\MysqlAdapter::INT_TINY, 'signed' => false, 'comment' => 'ISO 1 = Monday … 7 = Sunday'])
            ->addForeignKey('product_id', 'products', 'id', ['delete' => 'CASCADE'])
            ->create();

        $this->table('opening_hours', $opts + ['id' => false, 'primary_key' => ['weekday']])
            ->addColumn('weekday', 'integer', ['limit' => \Phinx\Db\Adapter\MysqlAdapter::INT_TINY, 'signed' => false])
            ->addColumn('open_time', 'time')
            ->addColumn('close_time', 'time')
            ->create();

        $this->table('pickup_windows', $opts)
            ->addColumn('weekday', 'integer', ['limit' => \Phinx\Db\Adapter\MysqlAdapter::INT_TINY, 'signed' => false])
            ->addColumn('start_time', 'time')
            ->addColumn('end_time', 'time')
            ->addColumn('capacity', 'integer', ['comment' => 'Max reservations in the window'])
            ->addIndex(['weekday', 'start_time'], ['unique' => true])
            ->create();

        $this->table('closed_days', $opts + ['id' => false, 'primary_key' => ['date']])
            ->addColumn('date', 'date')
            ->addColumn('note', 'string', ['limit' => 200, 'null' => true])
            ->create();
    }
}
