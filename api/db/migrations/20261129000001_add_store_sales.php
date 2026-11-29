<?php

declare(strict_types=1);

use Bakery\Support\JsonColumns;
use Phinx\Migration\AbstractMigration;

/**
 * Prodej na prodejně (T-1104): a walk-in sale is a reservation with channel `store`,
 * status picked_up (shown as «Prodáno»), no customer and no pickup window; window_start/end
 * hold the time of the sale. It counts against the daily limit like any active order.
 * `limit_raised` keeps what «Prodat nad limit» added to the day's limits per product, so a
 * void can take it back.
 */
final class AddStoreSales extends AbstractMigration
{
    use JsonColumns;

    public function up(): void
    {
        $this->table('reservations')
            ->changeColumn('channel', 'enum', ['values' => ['web', 'phone', 'store']])
            ->changeColumn('customer_id', 'integer', ['signed' => false, 'null' => true])
            ->addColumn('limit_raised', ...$this->json(['null' => true, 'after' => 'note', 'comment' => 'Store sale: {productId: pieces} added to the day limit']))
            ->addIndex(['channel', 'pickup_date'])
            ->update();
    }

    public function down(): void
    {
        $this->execute("DELETE FROM reservations WHERE channel = 'store'");
        $this->table('reservations')
            ->removeIndex(['channel', 'pickup_date'])
            ->removeColumn('limit_raised')
            ->changeColumn('customer_id', 'integer', ['signed' => false])
            ->changeColumn('channel', 'enum', ['values' => ['web', 'phone']])
            ->update();
    }
}
