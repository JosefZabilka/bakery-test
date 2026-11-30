<?php

declare(strict_types=1);

use Phinx\Migration\AbstractMigration;

/**
 * Category management (T-1193): categories can be archived (hidden on the website with their
 * products, reversible) and deleted. A deleted category stays as a row (deleted_at, slug freed as
 * «~<id>») because archived products and old statistics still point at it (products.category_id
 * is a RESTRICT foreign key). Two nullable columns only: runs on MySQL 5.6+ and MariaDB 10.3+.
 */
final class AddCategoryArchive extends AbstractMigration
{
    public function change(): void
    {
        $this->table('product_categories')
            ->addColumn('archived_at', 'datetime', ['null' => true, 'comment' => 'Hidden on the website with its products (UTC)'])
            ->addColumn('deleted_at', 'datetime', ['null' => true, 'comment' => 'Deleted in the admin; row kept for old products (UTC)'])
            ->update();
    }
}
