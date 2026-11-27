<?php

declare(strict_types=1);

use Phinx\Seed\AbstractSeed;

/** Shop settings (mock values, Q5). Existing keys are kept so admin edits survive a re-seed. */
final class A2SettingsSeeder extends AbstractSeed
{
    public function run(): void
    {
        $settings = [
            'shop_name' => 'Pekárna U Lípy',
            'address' => 'Lipová 12',
            'phone' => '+420 601 234 567',
            'sender_email' => 'objednavky@pekarnaulipy.cz',
            'sender_name' => 'Pekárna U Lípy',
            'web_url' => 'https://pekarnaulipy.cz',
            'order_cutoff' => '18:00',
            'days_ahead' => '7',
        ];
        $pdo = $this->getAdapter()->getConnection();
        $stmt = $pdo->prepare('INSERT IGNORE INTO settings (`key`, `value`, updated_at) VALUES (?, ?, UTC_TIMESTAMP())');
        foreach ($settings as $key => $value) {
            $stmt->execute([$key, $value]);
        }
    }
}
