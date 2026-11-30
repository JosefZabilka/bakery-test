<?php

declare(strict_types=1);

use Bakery\Delivery\DeliveryRepository;
use Phinx\Migration\AbstractMigration;

/**
 * Simplified delivery areas (T-1176): «Kam vozíme» is a list of PSČ + Obec only, and the customer
 * picks one of them in the cart. Street and distance are no longer used, so distance_km becomes
 * optional for new rows. The old columns stay (nothing is dropped, older values are kept) but are
 * ignored. Rows that differed only by street (or by case/diacritics of the town) collapse into one
 * PSČ + Obec row; delivery requests pointing at a removed duplicate move to the row that is kept.
 * Plain SQL that runs on MySQL 5.6+ and MariaDB 10.3+.
 */
final class SimplifyDeliveryAreas extends AbstractMigration
{
    public function up(): void
    {
        $this->table('delivery_zones')
            ->changeColumn('distance_km', 'decimal', ['precision' => 4, 'scale' => 1, 'null' => true, 'comment' => 'Unused since T-1176 (old rows keep it)'])
            ->changeColumn('street', 'string', ['limit' => 160, 'null' => true, 'comment' => 'Unused since T-1176 (old rows keep it)'])
            ->update();

        $keep = [];
        foreach ($this->fetchAll('SELECT id, postcode, city FROM delivery_zones ORDER BY id') as $row) {
            $key = DeliveryRepository::areaKey((string) $row['postcode'], (string) $row['city']);
            $id = (int) $row['id'];
            if (!isset($keep[$key])) {
                $keep[$key] = $id;
                continue;
            }
            $this->execute('UPDATE delivery_requests SET zone_id = ' . $keep[$key] . ' WHERE zone_id = ' . $id);
            $this->execute('DELETE FROM delivery_zones WHERE id = ' . $id);
        }
        $this->execute('UPDATE delivery_zones SET city = TRIM(city)');
    }

    public function down(): void
    {
        $this->execute('UPDATE delivery_zones SET distance_km = 0 WHERE distance_km IS NULL');
        $this->table('delivery_zones')
            ->changeColumn('distance_km', 'decimal', ['precision' => 4, 'scale' => 1, 'comment' => 'From the shop, entered by the owner'])
            ->changeColumn('street', 'string', ['limit' => 160, 'null' => true, 'comment' => 'NULL = the whole postcode'])
            ->update();
    }
}
