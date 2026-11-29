<?php

declare(strict_types=1);

use Bakery\Support\JsonColumns;
use Phinx\Migration\AbstractMigration;

/**
 * Phase 2 website: category page texts (Q8, edited in admin) and product detail fields (Q9).
 * Products already have `description` and `sort` (= the plan's sort_order) since phase 0.
 */
final class AddWebsiteCatalogColumns extends AbstractMigration
{
    use JsonColumns;

    public function change(): void
    {
        $this->table('product_categories')
            ->addColumn('title', 'string', ['limit' => 120, 'null' => true, 'after' => 'name', 'comment' => 'Category page heading (h1)'])
            ->addColumn('lead', 'string', ['limit' => 400, 'null' => true, 'after' => 'title'])
            ->addColumn('facts_json', ...$this->json(['null' => true, 'after' => 'lead', 'comment' => 'list of short fact rows']))
            ->addColumn('tips_json', ...$this->json(['null' => true, 'after' => 'facts_json', 'comment' => 'list of tip rows for the tip band']))
            ->addColumn('photo_path', 'string', ['limit' => 255, 'null' => true, 'after' => 'tips_json'])
            ->addColumn('photo_variants', ...$this->json(['null' => true, 'after' => 'photo_path']))
            ->addColumn('updated_at', 'datetime', ['null' => true])
            ->update();

        $this->table('products')
            ->addColumn('allergens', ...$this->json(['null' => true, 'after' => 'description', 'comment' => 'EU allergen numbers 1–14; NULL = not filled in yet']))
            ->addColumn('featured', 'boolean', ['default' => false, 'after' => 'visible_on_web', 'comment' => 'Shown on Domů "Rezervace na zítřek"'])
            ->update();

        // Diacritics-insensitive search compares in an accent-insensitive collation on the fly (DatabaseServer::SEARCH_COLLATION) (small catalogue, no index needed).
    }
}
