<?php

declare(strict_types=1);

use Phinx\Migration\AbstractMigration;

/**
 * Phase 5b Výroba: the shop-estimate sub-row («Prodejna (odhad …)») can be ticked as baked
 * per day and product, so Upečeno x / y reaches the full «Celkem upéct».
 */
final class CreateProductionEstimateBakes extends AbstractMigration
{
    public function up(): void
    {
        $this->table('production_estimate_bakes', ['signed' => false, 'collation' => 'utf8mb4_czech_ci', 'id' => false, 'primary_key' => ['date', 'product_id']])
            ->addColumn('date', 'date')
            ->addColumn('product_id', 'integer', ['signed' => false])
            ->addColumn('staff_user_id', 'integer', ['signed' => false, 'null' => true])
            ->addColumn('baked_at', 'datetime')
            ->addForeignKey('product_id', 'products', 'id', ['delete' => 'CASCADE'])
            ->addForeignKey('staff_user_id', 'staff_users', 'id', ['delete' => 'SET_NULL'])
            ->create();
    }

    public function down(): void
    {
        $this->table('production_estimate_bakes')->drop()->save();
    }
}
