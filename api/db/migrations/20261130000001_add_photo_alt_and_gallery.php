<?php

declare(strict_types=1);

use Bakery\Support\JsonColumns;
use Phinx\Migration\AbstractMigration;

/**
 * Multimedia (T-1120): a description (alt text) for product and category photos, extra product
 * photos for the detail gallery ([{path, variants, alt}]) and a separate 4:5 tile photo per
 * category (Domů «Co pečeme» tiles), as the Figma design has a 4:3 hero and a 4:5 tile.
 */
final class AddPhotoAltAndGallery extends AbstractMigration
{
    use JsonColumns;

    public function up(): void
    {
        $this->table('products')
            ->addColumn('photo_alt', 'string', ['limit' => 200, 'null' => true, 'after' => 'photo_variants', 'comment' => 'Alt text of the main photo'])
            ->addColumn('gallery', ...$this->json(['null' => true, 'after' => 'photo_alt', 'comment' => 'Extra detail photos [{path, variants, alt}]']))
            ->update();
        $this->table('product_categories')
            ->addColumn('photo_alt', 'string', ['limit' => 200, 'null' => true, 'after' => 'photo_variants'])
            ->addColumn('tile_photo_path', 'string', ['limit' => 255, 'null' => true, 'after' => 'photo_alt'])
            ->addColumn('tile_photo_variants', ...$this->json(['null' => true, 'after' => 'tile_photo_path']))
            ->update();
    }

    public function down(): void
    {
        $this->table('product_categories')->removeColumn('tile_photo_variants')->removeColumn('tile_photo_path')->removeColumn('photo_alt')->update();
        $this->table('products')->removeColumn('gallery')->removeColumn('photo_alt')->update();
    }
}
