<?php

declare(strict_types=1);

namespace Bakery\Reservations;

use Bakery\Delivery\DeliveryRepository;
use Bakery\Delivery\DeliveryRules;
use Bakery\Mail\EmailLayout;
use Bakery\Mail\EmailMessage;
use Bakery\Mail\Outbox;
use Bakery\Pickup\PickupCalendar;
use Bakery\Support\Clock;
use Bakery\Support\CzechFormat;
use Bakery\Support\Settings;

/**
 * E02 Rezervace přijata, E07 Rezervace změněna, E07b Rezervace zrušena (v6 layout, short
 * copy per Q14) and E08 Děkujeme po vyzvednutí (Figma 75:10777, outputs/t1049/emails-spec.md).
 * Only queued in the outbox, inside the caller's transaction. «Zobrazit / Zrušit objednávku»
 * are the signed links for everyone, with or without an account (T-963: no sign-in needed;
 * the guest page offers the account to signed-up customers).
 *
 * @phpstan-import-type Block from EmailLayout
 */
final class ReservationEmails
{
    private const STORNO = 'Storno podmínky: do lhůty zrušíte objednávku sami přes odkaz v tomto e-mailu, bez poplatku. Po lhůtě nám prosím zavolejte. Předem nic neplatíte, platíte až při vyzvednutí. Podrobnosti najdete v obchodních podmínkách.';

    /** Settings key of the optional E08 (on by default; the admin toggle comes in phase 4). */
    public const E08_SETTING = 'email_e08_enabled';
    /** Settings key of the optional E04 (toggle in E-maily, on by default). */
    public const E04_SETTING = 'email_e04_enabled';
    /** E04 waits this long before it leaves, so the «Vrátit» of the last tick can withdraw it. */
    public const READY_DELAY_MINUTES = 2;
    /** Settings keys of the optional delivery e-mails (toggles in E-maily, on by default). */
    public const E03_SETTING = 'email_e03_enabled';
    public const E05_SETTING = 'email_e05_enabled';

    public function __construct(
        private readonly Outbox $outbox,
        private readonly Settings $settings,
        private readonly OrderLinks $links,
        private readonly Clock $clock,
        private readonly string $webUrl,
        private readonly int $thanksDelayMinutes = ReservationStatusService::UNDO_MINUTES,
        private readonly int $readyDelayMinutes = self::READY_DELAY_MINUTES,
        private readonly ?DeliveryRepository $deliveries = null,
    ) {}

    /**
     * E03 Doručení potvrzeno (Figma 75:10193): the shop accepted the delivery request. Same
     * layout as E02 with the Doručení box and the cancel link (t963). Optional template.
     *
     * @param array<string, mixed> $row reservation row (delivery accepted)
     * @param list<array{name: string, qty: int, unitPriceCzk: int, lineTotalCzk: int}> $items
     */
    public function deliveryConfirmed(array $row, array $items): void
    {
        if (!$this->settings->bool(self::E03_SETTING, true)) {
            return;
        }
        $number = (int) $row['number'];
        $date = PickupCalendar::parseDate($row['pickup_date']);
        $window = CzechFormat::window((string) $row['window_start'], (string) $row['window_end']);
        $this->send($row, 'E03', "Doručení potvrzeno – objednávka č.\u{00A0}{$number} přijede " . CzechFormat::onWeekday($date), 'Doručení je potvrzené', [
            "Dobrý den, doručení objednávky č.\u{00A0}{$number} jsme potvrdili. Přivezeme ji " . CzechFormat::day($date) . ", {$window}.",
        ], $this->itemRows($items), (int) $row['total_czk'], $this->selfCancel(), 'Zobrazit objednávku');
    }

    /**
     * E05 Na cestě (Figma 75:10421): the driver left; the highlight box shows the expected
     * arrival window. Optional template.
     *
     * @param array<string, mixed> $row reservation row
     * @param array<string, mixed> $request delivery request with eta_from/eta_to
     */
    public function onTheWay(array $row, array $request): void
    {
        $email = $row['customer_email'];
        if (!is_string($email) || $email === '' || !$this->settings->bool(self::E05_SETTING, true) || $request['eta_from'] === null) {
            return;
        }
        $number = (int) $row['number'];
        $shop = $this->settings->shop();
        $tz = PickupCalendar::tz();
        $from = (new \DateTimeImmutable((string) $request['eta_from'], new \DateTimeZone('UTC')))->setTimezone($tz)->format('G:i');
        $to = (new \DateTimeImmutable((string) $request['eta_to'], new \DateTimeZone('UTC')))->setTimezone($tz)->format('G:i');
        $payable = (int) $row['total_czk'] + (int) $request['fee_czk'];
        $token = $this->links->token((int) $row['id'], $email);
        $subject = "Objednávka č.\u{00A0}{$number} je na cestě – dorazí mezi {$from} a\u{00A0}{$to}";
        $tel = 'tel:' . preg_replace('/[^0-9+]/', '', $shop['phone']);
        $rendered = $this->layout()->render(
            $subject,
            "Dorazí mezi {$from} a {$to}. Platíte při převzetí, " . CzechFormat::money($payable) . '.',
            'Vezeme vaši objednávku',
            ["Dobrý den, objednávka č.\u{00A0}{$number} právě vyjela. Řidič vám ji předá na adrese níže."],
            ['label' => 'Zobrazit objednávku', 'url' => $this->links->orderUrl($number, $token)],
            null,
            [
                ['type' => 'highlight', 'value' => "{$from}–{$to}", 'sub' => 'Kdy dorazíme'],
                ['type' => 'box', 'label' => 'Doručení', 'pairs' => [
                    ['Číslo objednávky', (string) $number],
                    ['Kam', self::addressLine($request)],
                    ['Platba', 'Platíte při převzetí, ' . CzechFormat::money($payable)],
                    ['Nebudete doma?', 'Zavolejte nám na ' . $shop['phone'], $tel],
                ]],
            ],
            footerNote: $this->footerNote(),
        );
        $this->outbox->enqueue(new EmailMessage('E05', $email, (string) $row['customer_name'], $subject, $rendered['html'], $rendered['text']), self::ref($row));
    }

    /**
     * «Odmítnout, jen osobně»: E07 (mandatory) – the order stays as a pickup order.
     *
     * @param array<string, mixed> $row reservation row after the change (pickup)
     * @param list<array{name: string, qty: int, unitPriceCzk: int, lineTotalCzk: int}> $items
     */
    public function deliveryDeclined(array $row, array $items, ?string $reason, bool $selfCancelEnabled): void
    {
        $number = (int) $row['number'];
        $window = CzechFormat::window((string) $row['window_start'], (string) $row['window_end']);
        $day = CzechFormat::day(PickupCalendar::parseDate($row['pickup_date']));
        $paragraphs = ["Dobrý den, doručení rezervace č.\u{00A0}{$number} tentokrát nezvládneme. Objednávku vám připravíme k\u{00A0}vyzvednutí v\u{00A0}prodejně {$day}, {$window}. Doprava se neplatí."];
        if ($reason !== null) {
            $paragraphs[] = 'Důvod: ' . $reason;
        }
        $paragraphs[] = 'Když vám to nevyhovuje, rezervaci zrušte odkazem níže nebo nám zavolejte.';
        $this->send($row, 'E07', "Rezervace č. {$number} byla změněna", 'Doručení tentokrát nezvládneme', $paragraphs, $this->itemRows($items), (int) $row['total_czk'], $selfCancelEnabled);
    }

    /**
     * E04 Připraveno k vyzvednutí (Figma 75:10327, highlight box per t941): when the order
     * becomes Připravená (every item packed in the workshop, or set by hand). Held back
     * READY_DELAY_MINUTES so an undone last tick withdraws it (readyWithdrawn). Optional
     * template: nothing is queued while E04 is switched off in E-maily.
     *
     * @param array<string, mixed> $row reservation row (ready)
     * @param list<array{name: string, qty: int, unitPriceCzk: int, lineTotalCzk: int}> $items
     */
    public function ready(array $row, array $items): void
    {
        $email = $row['customer_email'];
        if (!is_string($email) || $email === '' || !$this->settings->bool(self::E04_SETTING, true)) {
            return;
        }
        $number = (int) $row['number'];
        $shop = $this->settings->shop();
        $date = PickupCalendar::parseDate($row['pickup_date']);
        $day = $this->clock->local()->format('Y-m-d') === $date->format('Y-m-d') ? 'dnes' : CzechFormat::day($date);
        $window = CzechFormat::window((string) $row['window_start'], (string) $row['window_end']);
        $token = $this->links->token((int) $row['id'], $email);
        $subject = "Rezervace č. {$number} je připravená k vyzvednutí";
        $tel = 'tel:' . preg_replace('/[^0-9+]/', '', $shop['phone']);
        $rendered = $this->layout()->render(
            $subject,
            "Vyzvedněte si ji {$day}, {$window}. Platíte až na místě.",
            "Připraveno k\u{00A0}vyzvednutí",
            ["Dobrý den, vaši rezervaci č.\u{00A0}{$number} máme připravenou. Čeká na vás v\u{00A0}" . $this->settings->shopNameForms()['locative'] . '.'],
            ['label' => 'Zobrazit rezervaci', 'url' => $this->links->orderUrl($number, $token)],
            null,
            [
                ['type' => 'highlight', 'value' => mb_strtoupper(mb_substr($day, 0, 1)) . mb_substr($day, 1) . ', ' . $window, 'sub' => 'Kdy si ji můžete vyzvednout'],
                ['type' => 'box', 'label' => 'Vyzvednutí', 'pairs' => [
                    ['Číslo rezervace', (string) $number],
                    ['Kde', $shop['shopName'] . ', ' . $shop['address']],
                    ['Platba', 'Platíte při vyzvednutí, ' . CzechFormat::money((int) $row['total_czk'])],
                    ['Nestihnete to?', 'Zavolejte nám na ' . $shop['phone'], $tel],
                ]],
                ['type' => 'items', 'rows' => $this->itemRows($items), 'total' => CzechFormat::money((int) $row['total_czk'])],
            ],
            footerNote: $this->footerNote(),
        );
        $this->outbox->enqueue(
            new EmailMessage('E04', $email, (string) $row['customer_name'], $subject, $rendered['html'], $rendered['text']),
            self::ref($row),
            $this->readyDelayMinutes,
        );
    }

    /** @param array<string, mixed> $row */
    public function readyWithdrawn(array $row): int
    {
        return $this->outbox->withdraw(self::ref($row), 'E04');
    }

    /**
     * E08 Děkujeme after «Vydat». Held back until the undo of «Vydat» has run out, so an
     * undone hand-over withdraws it (thanksWithdrawn) before it ever leaves.
     *
     * @param array<string, mixed> $row reservation row (picked up)
     */
    public function thanks(array $row): void
    {
        $email = $row['customer_email'];
        if (!is_string($email) || $email === '' || !$this->settings->bool(self::E08_SETTING, true)) {
            return;
        }
        $rendered = $this->thanksContent($row);
        $this->outbox->enqueue(
            new EmailMessage('E08', $email, (string) $row['customer_name'], $rendered['subject'], $rendered['html'], $rendered['text']),
            self::ref($row),
            $this->thanksDelayMinutes,
        );
    }

    /** @param array<string, mixed> $row */
    public function thanksWithdrawn(array $row): int
    {
        return $this->outbox->withdraw(self::ref($row), 'E08');
    }

    /**
     * @param array<string, mixed> $row reservation row
     * @param list<array{name: string, qty: int, unitPriceCzk: int, lineTotalCzk: int}> $items
     */
    public function received(array $row, array $items, bool $selfCancelEnabled): void
    {
        $number = (int) $row['number'];
        if (($row['fulfilment'] ?? 'pickup') === 'delivery') {
            $hours = DeliveryRules::fromSettings($this->settings)->replyHours;
            $this->send($row, 'E02', "Rezervace č. {$number} je přijatá", 'Žádost o doručení máme', [
                "Děkujeme, rezervaci č.\u{00A0}{$number} s\u{00A0}žádostí o doručení jsme přijali. Doručení potvrdíme e-mailem do " . CzechFormat::hours($hours) . '. Platíte až při převzetí.',
            ], $this->itemRows($items), (int) $row['total_czk'], $selfCancelEnabled);

            return;
        }
        $this->send($row, 'E02', "Rezervace č. {$number} je přijatá", 'Rezervaci máme', [
            "Děkujeme, rezervaci č. {$number} jsme přijali. Pečivo vám připravíme, platíte až při vyzvednutí.",
        ], $this->itemRows($items), (int) $row['total_czk'], $selfCancelEnabled);
    }

    /**
     * @param array<string, mixed> $row reservation row after the change
     * @param list<array{name: string, qty: int, unitPriceCzk: int, lineTotalCzk: int}> $items after
     * @param list<array{name: string, qty: int, unitPriceCzk: int, lineTotalCzk: int}> $removed items no longer in the order
     */
    public function changed(array $row, array $items, array $removed, bool $selfCancelEnabled, ?string $text = null): void
    {
        $number = (int) $row['number'];
        $rows = $this->itemRows($items);
        foreach ($removed as $item) {
            $rows[] = ['name' => $item['name'], 'detail' => CzechFormat::pieces($item['qty']), 'price' => CzechFormat::money($item['lineTotalCzk']), 'struck' => true];
        }
        $this->send($row, 'E07', "Rezervace č. {$number} byla změněna", 'Rezervaci jsme upravili', [
            $text ?? "Vaši rezervaci č. {$number} jsme upravili. Tady je, jak teď vypadá.",
        ], $rows, (int) $row['total_czk'], $selfCancelEnabled);
    }

    /**
     * @param array<string, mixed> $row reservation row (cancelled)
     * @param list<array{name: string, qty: int, unitPriceCzk: int, lineTotalCzk: int}> $items
     */
    public function cancelled(array $row, array $items): void
    {
        $email = $row['customer_email'];
        if (!is_string($email) || $email === '') {
            return;
        }
        $number = (int) $row['number'];
        $day = CzechFormat::day(PickupCalendar::parseDate($row['pickup_date']));
        $paragraphs = $row['cancel_source'] === 'customer'
            ? ["Rezervaci č. {$number} na {$day} jste zrušili. Nic neplatíte a pečivo nabídneme dalším zákazníkům."]
            : ["Rezervaci č. {$number} na {$day} jsme zrušili. Nic neplatíte."];
        if ($row['cancel_source'] !== 'customer' && is_string($row['cancel_reason']) && $row['cancel_reason'] !== '') {
            $paragraphs[] = 'Důvod: ' . $row['cancel_reason'];
        }
        $paragraphs[] = 'Pokud jde o omyl, zavolejte nám a domluvíme se.';
        $rendered = $this->layout()->render(
            "Rezervace č. {$number} je zrušená",
            "Rezervace na {$day} je zrušená. Nic neplatíte.",
            'Rezervace je zrušená',
            $paragraphs,
            ['label' => 'Objednat znovu', 'url' => $this->links->menuUrl()],
            null,
            [['type' => 'items', 'rows' => $this->itemRows($items), 'total' => CzechFormat::money((int) $row['total_czk'])]],
            footerNote: $this->footerNote(),
        );
        $this->outbox->enqueue(new EmailMessage('E07b', $email, (string) $row['customer_name'], "Rezervace č. {$number} je zrušená", $rendered['html'], $rendered['text']));
    }

    /**
     * @param array<string, mixed> $row
     * @param list<array{name: string, detail: string, price: string, struck?: bool}> $itemRows
     * @param list<string> $paragraphs
     */
    private function send(array $row, string $template, string $subject, string $heading, array $paragraphs, array $itemRows, int $total, bool $selfCancelEnabled, string $button = 'Zobrazit objednávku'): void
    {
        $email = $row['customer_email'];
        if (!is_string($email) || $email === '') {
            return;
        }
        $number = (int) $row['number'];
        $shop = $this->settings->shop();
        $date = PickupCalendar::parseDate($row['pickup_date']);
        $day = CzechFormat::day($date);
        $window = CzechFormat::window((string) $row['window_start'], (string) $row['window_end']);
        $token = $this->links->token((int) $row['id'], $email);
        $tel = 'tel:' . preg_replace('/[^0-9+]/', '', $shop['phone']);

        $cancelUntil = ReservationRepository::utc($row['cancel_until'] === null ? null : (string) $row['cancel_until']);
        $canCancel = $selfCancelEnabled && $cancelUntil !== null;
        $cancelPairs = $canCancel
            ? [['Zrušit sami můžete do', CzechFormat::dayTime($cancelUntil)], ['Po lhůtě', 'zavolejte nám na ' . $shop['phone'], $tel]]
            : [['Zrušení', 'zavolejte nám na ' . $shop['phone'], $tel]];

        $request = ($row['fulfilment'] ?? 'pickup') === 'delivery' ? $this->deliveries?->forReservation((int) $row['id']) : null;
        $preheader = "Vyzvednutí {$day}, {$window}. Platíte při vyzvednutí.";
        if ($request !== null) {
            $fee = (int) $request['fee_czk'];
            $itemRows[] = ['name' => 'Doprava', 'detail' => $fee === 0 ? 'zdarma' : '', 'price' => CzechFormat::money($fee)];
            $total += $fee;
            $place = ['type' => 'box', 'label' => 'Doručení', 'pairs' => [
                ['Číslo rezervace', (string) $number],
                ['Den a čas', $day . ', ' . $window],
                ['Kam', self::addressLine($request)],
                ['Stav', match ($request['status']) {
                    'pending' => 'Čeká na potvrzení prodejnou',
                    default => 'Potvrzené',
                }],
                ['Platba', 'Platíte při převzetí, ' . CzechFormat::money($total)],
            ]];
            $preheader = "Doručení {$day}, {$window}. Platíte při převzetí.";
        } else {
            $place = ['type' => 'box', 'label' => 'Vyzvednutí', 'pairs' => [
                ['Číslo rezervace', (string) $number],
                ['Den a čas', $day . ', ' . $window],
                ['Kde', $shop['shopName'] . ', ' . $shop['address']],
                ['Platba', 'Platíte při vyzvednutí'],
            ]];
        }
        $blocks = [
            $place,
            ['type' => 'items', 'rows' => $itemRows, 'total' => CzechFormat::money($total)],
            ['type' => 'box', 'label' => 'Zrušení objednávky', 'pairs' => $cancelPairs],
        ];
        $after = $canCancel ? [['type' => 'link', 'label' => 'Zrušit objednávku', 'url' => $this->links->cancelUrl($number, $token)]] : [];

        $rendered = $this->layout()->render(
            $subject,
            $preheader,
            $heading,
            $paragraphs,
            ['label' => $button, 'url' => $this->links->orderUrl($number, $token)],
            self::STORNO,
            $blocks,
            $after,
            footerNote: $this->footerNote(),
        );
        $this->outbox->enqueue(new EmailMessage($template, $email, (string) $row['customer_name'], $subject, $rendered['html'], $rendered['text']));
    }

    /**
     * @param list<array{name: string, qty: int, unitPriceCzk: int, lineTotalCzk: int}> $items
     * @return list<array{name: string, detail: string, price: string}>
     */
    private function itemRows(array $items): array
    {
        return array_map(static fn(array $i): array => [
            'name' => $i['name'],
            'detail' => CzechFormat::pieces($i['qty']) . ' × ' . CzechFormat::money($i['unitPriceCzk']),
            'price' => CzechFormat::money($i['lineTotalCzk']),
        ], $items);
    }

    /**
     * @param array<string, mixed> $row
     * @return array{subject: string, html: string, text: string}
     */
    private function thanksContent(array $row): array
    {
        $number = (int) $row['number'];
        $subject = 'Děkujeme za nákup v ' . $this->settings->shopNameForms()['locative'];
        $now = $this->clock->local();
        $pickup = PickupCalendar::parseDate($row['pickup_date']);
        $when = $now->format('Y-m-d') === $pickup->format('Y-m-d') ? 'dnes' : CzechFormat::day($now);
        $promo = trim($this->settings->get('email_e08_promo'));
        $blocks = [];
        $image = trim($this->settings->get('email_e08_promo_image'));
        if ($promo !== '' && $image !== '') {
            $blocks[] = ['type' => 'image', 'file' => $image, 'alt' => trim($this->settings->get('email_e08_promo_alt'))];
        }
        if ($promo !== '') {
            $blocks[] = ['type' => 'text', 'text' => $promo];
        }
        $rendered = $this->layout()->render(
            $subject,
            $promo !== '' ? $promo : 'Rezervace č. ' . $number . ' je vyzvednutá. Dobrou chuť.',
            "Děkujeme a\u{00A0}dobrou chuť",
            [($row['fulfilment'] ?? 'pickup') === 'delivery'
                ? "Dobrý den, objednávku č.\u{00A0}{$number} jsme vám doručili {$when} v\u{00A0}" . $now->format('G:i') . '.'
                : "Dobrý den, rezervaci č.\u{00A0}{$number} jste si vyzvedli {$when} v\u{00A0}" . $now->format('G:i') . '.'],
            ['label' => 'Objednat znovu', 'url' => $this->links->menuUrl()],
            null,
            $blocks,
            footerNote: $this->footerNote(),
        );

        return ['subject' => $subject] + $rendered;
    }

    /** @param array<string, mixed> $request */
    private static function addressLine(array $request): string
    {
        $postcode = (string) $request['postcode'];

        return $request['street'] . ', ' . substr($postcode, 0, 3) . "\u{00A0}" . substr($postcode, 3) . ' ' . $request['city'];
    }

    private function selfCancel(): bool
    {
        return $this->settings->bool('self_cancel_enabled', true);
    }

    private function layout(): EmailLayout
    {
        return new EmailLayout($this->settings->emailShop(), $this->webUrl);
    }

    private function footerNote(): string
    {
        return "Tento e-mail jste dostali, protože máte rezervaci v\u{00A0}" . $this->settings->shopNameForms()['locative'] . '.';
    }

    /** @param array<string, mixed> $row */
    private static function ref(array $row): string
    {
        return 'reservation:' . (int) $row['id'];
    }
}
