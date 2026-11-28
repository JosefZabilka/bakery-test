<?php

declare(strict_types=1);

namespace Bakery\Mail;

/**
 * The v6 HTML e-mail layout (outputs/t941/coder-notes.md): 600 px table, inline CSS,
 * preheader, Georgia/Arial, bulletproof button with VML for Outlook, color-scheme meta +
 * one dark-mode media query, plain-text alternative. No images needed: the header
 * uses a text wordmark so the e-mail reads the same with images off.
 */
final class EmailLayout
{
    /**
     * @param array{shopName: string, address: string, phone: string, webUrl: string} $shop
     */
    public function __construct(private readonly array $shop) {}

    /**
     * @param list<string> $paragraphs plain text, escaped here
     * @param array{label: string, url: string}|null $button
     * @return array{html: string, text: string}
     */
    public function render(string $subject, string $preheader, string $heading, array $paragraphs, ?array $button = null, ?string $note = null): array
    {
        $e = static fn(string $s): string => htmlspecialchars($s, ENT_QUOTES | ENT_HTML5, 'UTF-8');
        $shop = $this->shop;
        $tel = 'tel:' . preg_replace('/[^0-9+]/', '', $shop['phone']);

        $body = '';
        foreach ($paragraphs as $p) {
            $body .= '<tr><td class="px ink" style="padding:0 40px 16px 40px;font:16px/24px Arial,Helvetica,sans-serif;color:#261C16;">' . $e($p) . '</td></tr>';
        }
        if ($button !== null) {
            $url = $e($button['url']);
            $label = $e($button['label']);
            $body .= <<<HTML
<tr><td class="px" style="padding:8px 40px 24px 40px;">
<!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="{$url}" style="height:56px;v-text-anchor:middle;width:280px;" arcsize="11%" fillcolor="#8C4A22" stroke="f"><w:anchorlock/><center style="color:#FFFFFF;font:bold 18px Arial,sans-serif;">{$label}</center></v:roundrect><![endif]-->
<!--[if !mso]><!--><table role="presentation" cellpadding="0" cellspacing="0" border="0" class="btn-table"><tr><td class="btn" bgcolor="#8C4A22" style="border-radius:6px;background:#8C4A22;"><a class="btn-a" href="{$url}" style="display:inline-block;min-width:176px;padding:16px 32px;font:bold 18px/24px Arial,Helvetica,sans-serif;color:#FFFFFF;text-decoration:none;text-align:center;border-radius:6px;">{$label}</a></td></tr></table><!--<![endif]-->
</td></tr>
HTML;
        }
        if ($note !== null) {
            $body .= '<tr><td class="px muted" style="padding:0 40px 32px 40px;font:14px/20px Arial,Helvetica,sans-serif;color:#6B5B4E;">' . $e($note) . '</td></tr>';
        }

        $html = <<<HTML
<!DOCTYPE html>
<html lang="cs" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>{$e($subject)}</title>
<style>
@media (max-width:620px){.px{padding-left:20px!important;padding-right:20px!important}.h1{font-size:26px!important;line-height:34px!important}.btn-table{width:100%!important}.btn-a{display:block!important}}
@media (prefers-color-scheme:dark){.paper{background:#1B1511!important}.surface{background:#241C17!important}.sunken{background:#2E241D!important}.ink,.h1{color:#F3ECE2!important}.muted{color:#B9A898!important}.btn{background:#D98C5A!important}.btn-a{color:#1B1511!important}.line{border-color:#3A2F27!important}a{color:#D98C5A}}
</style>
</head>
<body class="paper" style="margin:0;padding:0;background:#F5EFE4;">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">{$e($preheader)}&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="paper" style="background:#F5EFE4;">
<tr><td align="center" style="padding:40px 0;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" class="surface" style="width:100%;max-width:600px;background:#FFFBF3;">
<tr><td class="px" style="padding:32px 40px 24px 40px;"><a href="{$e($shop['webUrl'])}" style="font:bold 22px/28px Georgia,'Times New Roman',serif;color:#8C4A22;text-decoration:none;">{$e($shop['shopName'])}</a></td></tr>
<tr><td class="px" style="padding:0 40px;"><div class="line" style="border-top:1px solid #E1D6C3;font-size:0;line-height:0;">&nbsp;</div></td></tr>
<tr><td class="px" style="padding:32px 40px 16px 40px;"><h1 class="h1" style="margin:0;font:bold 30px/38px Georgia,'Times New Roman',serif;color:#261C16;">{$e($heading)}</h1></td></tr>
{$body}
<tr><td class="sunken px muted" style="padding:24px 40px;background:#EDE4D5;font:13px/20px Arial,Helvetica,sans-serif;color:#6B5B4E;">{$e($shop['shopName'])} · {$e($shop['address'])} · <a href="{$e($tel)}" style="color:#6B5B4E;text-decoration:underline;">{$e($shop['phone'])}</a><br><a href="{$e($shop['webUrl'])}" style="color:#6B5B4E;text-decoration:underline;">{$e(preg_replace('#^https?://#', '', $shop['webUrl']) ?? '')}</a></td></tr>
</table>
</td></tr>
</table>
</body>
</html>
HTML;

        $text = $heading . "\n\n" . implode("\n\n", $paragraphs);
        if ($button !== null) {
            $text .= "\n\n" . $button['label'] . ': ' . $button['url'];
        }
        if ($note !== null) {
            $text .= "\n\n" . $note;
        }
        $text .= "\n\n-- \n" . $shop['shopName'] . ', ' . $shop['address'] . ', ' . $shop['phone'] . "\n" . $shop['webUrl'] . "\n";

        return ['html' => $html, 'text' => $text];
    }
}
