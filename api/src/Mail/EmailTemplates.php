<?php

declare(strict_types=1);

namespace Bakery\Mail;

use Bakery\Audit\AuditLog;
use Bakery\Auth\StaffSession;
use Bakery\Http\ApiError;
use Bakery\Reservations\ReservationRepository;
use Bakery\Support\Clock;
use Bakery\Support\Config;
use Bakery\Support\Database;
use Bakery\Support\Settings;

/**
 * The 8 customer e-mails (N01–N03, N07–N10). E01/E02/E06/E07 are mandatory; E03/E04/E05/E08
 * can be switched off. A toggle is the setting email_<key>_enabled (E08 already reads it
 * since phase 3; E03/E04/E05 senders arrive with phases 5–6 and must ask enabled()).
 */
final class EmailTemplates
{
    /** @var array<string, array{name: string, trigger: string, mandatory: bool, outbox: list<string>}> */
    public const TEMPLATES = [
        'E01' => ['name' => 'Vítejte – ověření e-mailu', 'trigger' => 'Po registraci zákazníka', 'mandatory' => true, 'outbox' => ['E01']],
        'E02' => ['name' => 'Rezervace přijata', 'trigger' => 'Po odeslání rezervace (web i telefon s e-mailem)', 'mandatory' => true, 'outbox' => ['E02']],
        'E03' => ['name' => 'Doručení potvrzeno', 'trigger' => 'Když prodejna přijme žádost o doručení', 'mandatory' => false, 'outbox' => ['E03']],
        'E04' => ['name' => 'Připraveno k vyzvednutí', 'trigger' => 'Když je objednávka připravená', 'mandatory' => false, 'outbox' => ['E04']],
        'E05' => ['name' => 'Na cestě', 'trigger' => 'Když objednávka odjede k zákazníkovi', 'mandatory' => false, 'outbox' => ['E05']],
        'E06' => ['name' => 'Obnovení hesla', 'trigger' => 'Když zákazník zapomene heslo', 'mandatory' => true, 'outbox' => ['E06']],
        'E07' => ['name' => 'Rezervace změněna nebo zrušena', 'trigger' => 'Po úpravě nebo zrušení rezervace', 'mandatory' => true, 'outbox' => ['E07', 'E07b']],
        'E08' => ['name' => 'Děkujeme', 'trigger' => 'Po vydání objednávky', 'mandatory' => false, 'outbox' => ['E08']],
    ];

    /** System e-mails that are not one of the 8 (names for Zprávy). */
    public const SYSTEM = [
        'staff_password_reset' => 'Nové heslo do administrace',
        'staff_invitation' => 'Pozvánka do administrace',
    ];

    public function __construct(
        private readonly \PDO $pdo,
        private readonly Clock $clock,
        private readonly Settings $settings,
        private readonly Config $config,
        private readonly AuditLog $audit,
    ) {}

    public static function setting(string $key): string
    {
        return 'email_' . strtolower($key) . '_enabled';
    }

    public function enabled(string $key): bool
    {
        $template = self::TEMPLATES[$key] ?? null;

        return $template !== null && ($template['mandatory'] || $this->settings->bool(self::setting($key), true));
    }

    /**
     * How e-mails leave: "smtp" (a real server), "simulation" (a local catcher such as
     * Mailpit: nothing reaches customers) or "off" (no SMTP configured: nothing is sent,
     * not even the mandatory e-mails; they wait in the outbox).
     */
    public function sendingMode(): string
    {
        // .env MAIL_HOST wins (dev, tests); otherwise «E-maily › Odesílání» (MailServer).
        $host = strtolower(trim($this->config->get('MAIL_HOST', '')) ?: trim($this->settings->get('smtp_host')));
        if ($host === '') {
            return 'off';
        }
        if (in_array($host, ['127.0.0.1', 'localhost', '::1', 'mailpit'], true) || $this->config->bool('MAIL_SIMULATION')) {
            return 'simulation';
        }

        return 'smtp';
    }

    public static function name(string $outboxTemplate): string
    {
        foreach (self::TEMPLATES as $key => $t) {
            if (in_array($outboxTemplate, $t['outbox'], true)) {
                return $outboxTemplate === 'E07b' ? 'Rezervace zrušena' : $t['name'];
            }
        }

        return self::SYSTEM[$outboxTemplate] ?? $outboxTemplate;
    }

    /** @return array<string, mixed> */
    public function list(): array
    {
        $last = [];
        foreach (Database::all($this->pdo, 'SELECT template, MAX(sent_at) AS last_sent FROM email_outbox WHERE status = \'sent\' GROUP BY template') as $r) {
            $last[(string) $r['template']] = (string) $r['last_sent'];
        }
        $rows = [];
        foreach (self::TEMPLATES as $key => $t) {
            $sent = array_filter(array_map(static fn(string $o): ?string => $last[$o] ?? null, $t['outbox']));
            $rows[] = [
                'key' => $key,
                'name' => $t['name'],
                'trigger' => $t['trigger'],
                'mandatory' => $t['mandatory'],
                'enabled' => $this->enabled($key),
                'lastSentAt' => $sent === [] ? null : ReservationRepository::iso(max($sent)),
            ];
        }
        $optional = array_filter($rows, static fn(array $r): bool => !$r['mandatory']);

        return [
            'templates' => $rows,
            'allOptionalOff' => array_filter($optional, static fn(array $r): bool => $r['enabled']) === [],
            'sending' => ['mode' => $this->sendingMode(), 'connected' => $this->sendingMode() !== 'off'],
        ];
    }

    /**
     * PATCH /admin/email-templates/{key} {enabled}: instant save (the admin's undo sends the
     * old value back). Mandatory e-mails can't be switched off.
     *
     * @param array<string, mixed> $body
     * @return array<string, mixed> the template row
     */
    public function update(string $key, array $body, StaffSession $me, string $ip): array
    {
        $template = self::TEMPLATES[$key] ?? null;
        if ($template === null) {
            throw new ApiError(404, 'not_found', 'Šablona nenalezena.');
        }
        $enabled = $body['enabled'] ?? null;
        if (!is_bool($enabled)) {
            throw ApiError::validation(['enabled' => 'Pošlete true nebo false.']);
        }
        if ($template['mandatory']) {
            throw new ApiError(409, 'template_mandatory', 'Tento e-mail je povinný a vypnout nejde.');
        }
        Database::transaction($this->pdo, function () use ($key, $enabled, $me, $ip): void {
            $before = $this->enabled($key);
            $this->settings->set(self::setting($key), $enabled ? '1' : '0', $this->clock->nowDb());
            $this->audit->record($me->userId, 'email_template.toggle', 'email_template', $key, ['enabled' => $before], ['enabled' => $enabled], $ip);
        });

        foreach ($this->list()['templates'] as $row) {
            if ($row['key'] === $key) {
                return $row;
            }
        }
        throw new \LogicException('unreachable');
    }
}
