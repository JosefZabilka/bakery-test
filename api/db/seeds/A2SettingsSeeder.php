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
            // Declined forms for e-mail copy: "na webu Pekárny U Lípy", "v Pekárně U Lípy".
            'shop_name_genitive' => 'Pekárny U Lípy',
            'shop_name_locative' => 'Pekárně U Lípy',
            'address' => 'Lipová 12',
            'phone' => '+420 601 234 567',
            'sender_email' => 'objednavky@pekarnaulipy.cz',
            'sender_name' => 'Pekárna U Lípy',
            'web_url' => 'https://pekarnaulipy.cz',
            // Nastavení (goal #32, SettingsSchema): today's U Lípy values. `address` and
            // `sender_*` above stay for older code; the registry reads the keys below.
            'address_street' => 'Lipová 12',
            'address_city' => 'Brno-Žabovřesky',
            'address_zip' => '616 00',
            'contact_email' => 'objednavky@pekarnaulipy.cz',
            'about_short' => 'Kváskový chléb a pečivo ze Žabovřesk. Pečeme od 4:30, mouku bereme z mlýna Herbia v Mohelnici.',
            'legal_operator' => 'Pekárna U Lípy',
            'legal_ico' => '',
            'legal_dic' => '',
            'legal_address' => 'Lipová 12, 616 00 Brno-Žabovřesky',
            'payment_note' => 'Platíte až při vyzvednutí, hotově nebo kartou.',
            'cancel_terms_text' => 'Storno podmínky: do lhůty zrušíte objednávku sami přes odkaz v tomto e-mailu, bez poplatku. Po lhůtě nám prosím zavolejte. Předem nic neplatíte, platíte až při vyzvednutí. Podrobnosti najdete v obchodních podmínkách.',
            'brand_accent' => '#8C4A22',
            'storefront_alt' => 'Výloha pekárny U Lípy na Lipové ulici',
            'mail_from_email' => 'objednavky@pekarnaulipy.cz',
            'mail_from_name' => 'Pekárna U Lípy',
            'web_mode' => 'shipped',
            'order_page_mode' => 'customer_site',
            'allowed_origins' => '[]',
            'order_cutoff' => '18:00',
            'days_ahead' => '7',
            // Self-cancel (T-963, Q24 defaults); the large-order threshold is Q22's shared setting.
            'self_cancel_enabled' => '1',
            'self_cancel_days_before' => '1',
            'self_cancel_time' => '18:00',
            'large_self_cancel_days_before' => '2',
            'large_self_cancel_time' => '18:00',
            'large_order_min_qty' => '20',
            'large_order_min_total_czk' => '1500',
            // E08 Děkujeme after «Vydat» (optional e-mail, admin toggle in phase 4). The seasonal
            // promo paragraph + photo (file in web/public/email/) are empty = left out.
            'email_e08_enabled' => '1',
            'email_e08_promo' => '',
            'email_e08_promo_image' => '',
            'email_e08_promo_alt' => '',
        ];
        $pdo = $this->getAdapter()->getConnection();
        $stmt = $pdo->prepare('INSERT IGNORE INTO settings (`key`, `value`, updated_at) VALUES (?, ?, UTC_TIMESTAMP())');
        foreach ($settings as $key => $value) {
            $stmt->execute([$key, $value]);
        }
    }
}
