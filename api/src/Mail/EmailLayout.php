<?php

declare(strict_types=1);

namespace Bakery\Mail;

use Bakery\Settings\SettingsSchema;

/**
 * The v6 HTML e-mail layout (outputs/t941/coder-notes.md): 600 px table, inline CSS,
 * preheader, Georgia/Arial, bulletproof button with VML for Outlook, light-only colour scheme
 * (stops clients from auto-inverting), plain-text alternative. Everything about the bakery
 * (name, address, phone, web, brand colour) comes from $shop (Settings::emailShop()); empty
 * parts are left out of the header and footer. Images (logo, photos) come from
 * the website's /email/ folder when an asset base URL is given; every e-mail reads the same
 * with images off (the logo's alt text is styled as the wordmark).
 *
 * Blocks (rows of the v6 layout, "tr souhrn" / "tr položky" / "tr odkaz"):
 * - box: label + stacked key/value pairs (value may be a tel: link)
 * - items: item | price rows, struck items carry "nebude" (never strike alone)
 * - link: an underlined secondary link
 * - text: one more paragraph (after an image)
 * - image: a full-width 600×260 photo (@2x file), skipped without an asset base and in plain text
 *
 * @phpstan-type Block array{type: 'box', label: string, pairs: list<array{0: string, 1: string, 2?: string}>}|array{type: 'items', rows: list<array{name: string, detail: string, price: string, struck?: bool}>, total: string}|array{type: 'link', label: string, url: string}|array{type: 'image', file: string, alt: string}|array{type: 'text', text: string}|array{type: 'highlight', value: string, sub: string}
 */
final class EmailLayout
{
    /**
     * @param array{shopName: string, address: string, phone: string, webUrl: string, accent?: string} $shop
     */
    public function __construct(private readonly array $shop, private readonly ?string $assetBase = null)
    {
        $accent = strtoupper($shop['accent'] ?? '');
        // Goes into style attributes unescaped: only a validated #RRGGBB, else the product default.
        $this->accent = preg_match('/^#[0-9A-F]{6}$/', $accent) === 1 ? $accent : (string) SettingsSchema::default('brand_accent');
    }

    private readonly string $accent;

    /**
     * @param list<string> $paragraphs plain text, escaped here
     * @param array{label: string, url: string}|null $button
     * @param list<Block> $blocks rows between the text and the button (boxes, item tables)
     * @param list<Block> $afterButton rows right after the button (secondary links)
     * @param list<Block> $beforeHeading rows between the logo and the heading (a hero photo)
     * @param string|null $footerNote why the e-mail came (second footer line)
     * @return array{html: string, text: string}
     */
    public function render(string $subject, string $preheader, string $heading, array $paragraphs, ?array $button = null, ?string $note = null, array $blocks = [], array $afterButton = [], array $beforeHeading = [], ?string $footerNote = null): array
    {
        $e = static fn(string $s): string => htmlspecialchars($s, ENT_QUOTES | ENT_HTML5, 'UTF-8');
        $shop = $this->shop;
        $accent = $this->accent;
        $tel = 'tel:' . preg_replace('/[^0-9+]/', '', $shop['phone']);

        $body = '';
        foreach ($paragraphs as $p) {
            $body .= '<tr><td class="px ink" style="padding:0 40px 16px 40px;font:16px/24px Arial,Helvetica,sans-serif;color:#261C16;">' . $e($p) . '</td></tr>';
        }
        $body .= $this->blocksHtml($blocks);
        if ($button !== null) {
            $url = $e($button['url']);
            $label = $e($button['label']);
            $body .= <<<HTML
<tr><td class="px" style="padding:8px 40px 24px 40px;">
<!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="{$url}" style="height:56px;v-text-anchor:middle;width:280px;" arcsize="11%" fillcolor="{$accent}" stroke="f"><w:anchorlock/><center style="color:#FFFFFF;font:bold 18px Arial,sans-serif;">{$label}</center></v:roundrect><![endif]-->
<!--[if !mso]><!--><table role="presentation" cellpadding="0" cellspacing="0" border="0" class="btn-table"><tr><td class="btn" bgcolor="{$accent}" style="border-radius:6px;background:{$accent};"><a class="btn-a" href="{$url}" style="display:inline-block;min-width:176px;padding:16px 32px;font:bold 18px/24px Arial,Helvetica,sans-serif;color:#FFFFFF;text-decoration:none;text-align:center;border-radius:6px;">{$label}</a></td></tr></table><!--<![endif]-->
</td></tr>
HTML;
        }
        $body .= $this->blocksHtml($afterButton);
        if ($note !== null) {
            $body .= '<tr><td class="px muted" style="padding:0 40px 32px 40px;font:14px/20px Arial,Helvetica,sans-serif;color:#6B5B4E;">' . $e($note) . '</td></tr>';
        }

        $hero = $this->blocksHtml($beforeHeading);
        $logo = $this->assetBase === null
            ? $e($shop['shopName'])
            : '<img src="' . $e($this->assetUrl('logo.png')) . '" width="156" height="52" alt="' . $e($shop['shopName']) . '" style="display:block;border:0;outline:none;font:bold 22px/28px Georgia,\'Times New Roman\',serif;color:' . $accent . ';">';
        $footer = $footerNote === null ? '' : $e($footerNote) . '<br>';
        $webUrl = $shop['webUrl'];
        $brand = $webUrl === ''
            ? $logo
            : '<a class="lnk" href="' . $e($webUrl) . '" style="font:bold 22px/28px Georgia,\'Times New Roman\',serif;color:' . $accent . ';text-decoration:none;">' . $logo . '</a>';
        $contact = array_values(array_filter([
            $e($shop['shopName']),
            $e($shop['address']),
            $shop['phone'] === '' ? '' : '<a class="muted" href="' . $e($tel) . '" style="color:#6B5B4E;text-decoration:underline;">' . $e($shop['phone']) . '</a>',
        ], static fn(string $part): bool => $part !== ''));
        $web = $webUrl === '' ? '' : '<a class="muted" href="' . $e($webUrl) . '" style="color:#6B5B4E;text-decoration:underline;">' . $e(preg_replace('#^https?://#', '', $webUrl) ?? '') . '</a>';
        $footerHtml = implode(' · ', $contact) . '<br>' . $footer . $web;

        $html = <<<HTML
<!DOCTYPE html>
<html lang="cs" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light">
<title>{$e($subject)}</title>
<style>
@media (max-width:620px){.px{padding-left:20px!important;padding-right:20px!important}.h1{font-size:26px!important;line-height:34px!important}.btn-table{width:100%!important}.btn-a{display:block!important}}
</style>
</head>
<body class="paper" style="margin:0;padding:0;background:#F5EFE4;">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">{$e($preheader)}&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="paper" style="background:#F5EFE4;">
<tr><td align="center" style="padding:40px 0;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" class="surface" style="width:100%;max-width:600px;background:#FFFBF3;">
<tr><td class="px" style="padding:32px 40px 24px 40px;">{$brand}</td></tr>
<tr><td class="px" style="padding:0 40px;"><div class="line" style="border-top:1px solid #E1D6C3;font-size:0;line-height:0;">&nbsp;</div></td></tr>
{$hero}<tr><td class="px" style="padding:32px 40px 16px 40px;"><h1 class="h1" style="margin:0;font:bold 30px/38px Georgia,'Times New Roman',serif;color:#261C16;">{$e($heading)}</h1></td></tr>
{$body}
<tr><td class="sunken px muted" style="padding:24px 40px;background:#EDE4D5;font:13px/20px Arial,Helvetica,sans-serif;color:#6B5B4E;">{$footerHtml}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
HTML;

        $text = $heading . "\n\n" . implode("\n\n", $paragraphs);
        $text .= $this->blocksText($blocks);
        if ($button !== null) {
            $text .= "\n\n" . $button['label'] . ': ' . $button['url'];
        }
        $text .= $this->blocksText($afterButton);
        if ($note !== null) {
            $text .= "\n\n" . $note;
        }
        $text .= "\n\n-- \n" . implode(', ', array_filter([$shop['shopName'], $shop['address'], $shop['phone']], static fn(string $part): bool => $part !== '')) . "\n"
            . ($footerNote === null ? '' : $footerNote . "\n") . ($webUrl === '' ? '' : $webUrl . "\n");

        return ['html' => $html, 'text' => $text];
    }

    /** @param list<Block> $blocks */
    private function blocksHtml(array $blocks): string
    {
        $e = static fn(string $s): string => htmlspecialchars($s, ENT_QUOTES | ENT_HTML5, 'UTF-8');
        $accent = $this->accent;
        $html = '';
        foreach ($blocks as $block) {
            if ($block['type'] === 'box') {
                $inner = '<div class="muted" style="font:bold 12px/16px Arial,Helvetica,sans-serif;letter-spacing:1px;text-transform:uppercase;color:#6B5B4E;padding-bottom:8px;">' . $e($block['label']) . '</div>';
                foreach ($block['pairs'] as $pair) {
                    $value = isset($pair[2])
                        ? '<a class="lnk" href="' . $e($pair[2]) . '" style="color:' . $accent . ';text-decoration:underline;">' . $e($pair[1]) . '</a>'
                        : $e($pair[1]);
                    $inner .= '<div class="muted" style="font:13px/18px Arial,Helvetica,sans-serif;color:#6B5B4E;padding-top:8px;">' . $e($pair[0]) . '</div>'
                        . '<div class="ink" style="font:bold 16px/22px Arial,Helvetica,sans-serif;color:#261C16;">' . $value . '</div>';
                }
                $html .= '<tr><td class="px" style="padding:0 40px 16px 40px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>'
                    . '<td class="sunken" style="padding:20px;background:#EDE4D5;border-radius:4px;">' . $inner . '</td></tr></table></td></tr>';
            } elseif ($block['type'] === 'items') {
                $rows = '';
                foreach ($block['rows'] as $row) {
                    $struck = ($row['struck'] ?? false) === true;
                    $name = $struck ? '<s>' . $e($row['name']) . '</s> nebude' : $e($row['name']);
                    $rows .= '<tr><td class="ink line" style="padding:10px 0;border-bottom:1px solid #E1D6C3;font:15px/22px Arial,Helvetica,sans-serif;color:#261C16;">'
                        . $name . '<br><span class="muted" style="font-size:13px;color:#6B5B4E;">' . $e($row['detail']) . '</span></td>'
                        . '<td class="ink line" align="right" style="padding:10px 0;border-bottom:1px solid #E1D6C3;font:bold 15px/22px Arial,Helvetica,sans-serif;color:#261C16;white-space:nowrap;">'
                        . ($struck ? '<s>' . $e($row['price']) . '</s>' : $e($row['price'])) . '</td></tr>';
                }
                $rows .= '<tr><td class="ink" style="padding:12px 0 0 0;font:bold 16px/22px Arial,Helvetica,sans-serif;color:#261C16;">Celkem</td>'
                    . '<td class="ink" align="right" style="padding:12px 0 0 0;font:bold 16px/22px Arial,Helvetica,sans-serif;color:#261C16;white-space:nowrap;">' . $e($block['total']) . '</td></tr>';
                $html .= '<tr><td class="px" style="padding:0 40px 24px 40px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">' . $rows . '</table></td></tr>';
            } elseif ($block['type'] === 'highlight') {
                // E04/E05 highlight (t941): accent/crust-subtle box, Georgia Bold 28/34 value, 14/20 muted line.
                $html .= '<tr><td class="px" style="padding:0 40px 16px 40px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>'
                    . '<td style="padding:20px;background:#F1E2D3;border-radius:4px;">'
                    . '<div class="ink" style="font:bold 28px/34px Georgia,\'Times New Roman\',serif;color:#261C16;">' . $e($block['value']) . '</div>'
                    . '<div class="muted" style="font:14px/20px Arial,Helvetica,sans-serif;color:#6B5B4E;padding-top:4px;">' . $e($block['sub']) . '</div>'
                    . '</td></tr></table></td></tr>';
            } elseif ($block['type'] === 'text') {
                $html .= '<tr><td class="px ink" style="padding:16px 40px 16px 40px;font:16px/24px Arial,Helvetica,sans-serif;color:#261C16;">' . $e($block['text']) . '</td></tr>';
            } elseif ($block['type'] === 'image') {
                if ($this->assetBase !== null) {
                    $html .= '<tr><td style="padding:0 0 8px 0;"><img src="' . $e($this->assetUrl($block['file'])) . '" width="600" height="260" alt="' . $e($block['alt'])
                        . '" style="display:block;width:100%;max-width:600px;height:auto;border:0;outline:none;font:14px/20px Arial,Helvetica,sans-serif;color:#6B5B4E;"></td></tr>';
                }
            } else {
                $html .= '<tr><td class="px" style="padding:0 40px 24px 40px;font:16px/24px Arial,Helvetica,sans-serif;"><a class="lnk" href="' . $e($block['url']) . '" style="color:' . $accent . ';text-decoration:underline;">' . $e($block['label']) . '</a></td></tr>';
            }
        }

        return $html;
    }

    /** @param list<Block> $blocks */
    private function blocksText(array $blocks): string
    {
        $text = '';
        foreach ($blocks as $block) {
            if ($block['type'] === 'box') {
                $text .= "\n\n" . mb_strtoupper($block['label']);
                foreach ($block['pairs'] as $pair) {
                    $text .= "\n" . $pair[0] . ': ' . $pair[1];
                }
            } elseif ($block['type'] === 'items') {
                $text .= "\n";
                foreach ($block['rows'] as $row) {
                    $struck = ($row['struck'] ?? false) === true;
                    $text .= "\n- " . $row['name'] . ($struck ? ' (nebude)' : '') . ', ' . $row['detail'] . ': ' . $row['price'];
                }
                $text .= "\nCelkem: " . $block['total'];
            } elseif ($block['type'] === 'link') {
                $text .= "\n\n" . $block['label'] . ': ' . $block['url'];
            } elseif ($block['type'] === 'highlight') {
                $text .= "\n\n" . $block['sub'] . ': ' . $block['value'];
            } elseif ($block['type'] === 'text') {
                $text .= "\n\n" . $block['text'];
            }
        }

        return $text;
    }

    private function assetUrl(string $file): string
    {
        return rtrim((string) $this->assetBase, '/') . '/email/' . rawurlencode($file);
    }
}
