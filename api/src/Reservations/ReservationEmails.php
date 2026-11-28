<?php

declare(strict_types=1);

namespace Bakery\Reservations;

use Bakery\Mail\EmailLayout;
use Bakery\Mail\EmailMessage;
use Bakery\Mail\Outbox;
use Bakery\Pickup\PickupCalendar;
use Bakery\Support\CzechFormat;
use Bakery\Support\Settings;

/**
 * E02 Rezervace přijata, E07 Rezervace změněna, E07b Rezervace zrušena (v6 layout, short
 * copy per Q14). Only queued in the outbox, inside the caller's transaction.
 *
 * @phpstan-import-type Block from EmailLayout
 */
final class ReservationEmails
{
    private const STORNO = 'Storno podmínky: do lhůty zrušíte objednávku sami přes odkaz v tomto e-mailu, bez poplatku. Po lhůtě nám prosím zavolejte. Předem nic neplatíte, platíte až při vyzvednutí. Podrobnosti najdete v obchodních podmínkách.';

    public function __construct(
        private readonly Outbox $outbox,
        private readonly Settings $settings,
        private readonly OrderLinks $links,
    ) {}

    /**
     * @param array<string, mixed> $row reservation row
     * @param list<array{name: string, qty: int, unitPriceCzk: int, lineTotalCzk: int}> $items
     */
    public function received(array $row, array $items, bool $selfCancelEnabled): void
    {
        $number = (int) $row['number'];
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
        $layout = new EmailLayout($this->settings->shop());
        $rendered = $layout->render(
            "Rezervace č. {$number} je zrušená",
            "Rezervace na {$day} je zrušená. Nic neplatíte.",
            'Rezervace je zrušená',
            $paragraphs,
            ['label' => 'Objednat znovu', 'url' => $this->links->menuUrl()],
            null,
            [['type' => 'items', 'rows' => $this->itemRows($items), 'total' => CzechFormat::money((int) $row['total_czk'])]],
        );
        $this->outbox->enqueue(new EmailMessage('E07b', $email, (string) $row['customer_name'], "Rezervace č. {$number} je zrušená", $rendered['html'], $rendered['text']));
    }

    /**
     * @param array<string, mixed> $row
     * @param list<array{name: string, detail: string, price: string, struck?: bool}> $itemRows
     * @param list<string> $paragraphs
     */
    private function send(array $row, string $template, string $subject, string $heading, array $paragraphs, array $itemRows, int $total, bool $selfCancelEnabled): void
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

        $blocks = [
            ['type' => 'box', 'label' => 'Vyzvednutí', 'pairs' => [
                ['Číslo rezervace', (string) $number],
                ['Den a čas', $day . ', ' . $window],
                ['Kde', $shop['shopName'] . ', ' . $shop['address']],
                ['Platba', 'Platíte při vyzvednutí'],
            ]],
            ['type' => 'items', 'rows' => $itemRows, 'total' => CzechFormat::money($total)],
            ['type' => 'box', 'label' => 'Zrušení objednávky', 'pairs' => $cancelPairs],
        ];
        $after = $canCancel ? [['type' => 'link', 'label' => 'Zrušit objednávku', 'url' => $this->links->cancelUrl($number, $token)]] : [];

        $rendered = (new EmailLayout($shop))->render(
            $subject,
            "Vyzvednutí {$day}, {$window}. Platíte při vyzvednutí.",
            $heading,
            $paragraphs,
            ['label' => 'Zobrazit objednávku', 'url' => $this->links->orderUrl($number, $token)],
            self::STORNO,
            $blocks,
            $after,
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
}
