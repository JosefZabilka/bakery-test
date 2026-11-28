<?php

declare(strict_types=1);

namespace Bakery\Settings;

use Bakery\Support\Clock;
use Bakery\Support\Database;
use Bakery\Support\Settings;

/**
 * Daily tally of browser calls from other origins (accepted / rejected / reservations) for
 * «Propojení s webem › Stav propojení» and «Zkontrolovat propojení». One upsert per call.
 */
final class WebTraffic
{
    public function __construct(private readonly \PDO $pdo, private readonly Clock $clock, private readonly Settings $settings) {}

    public function record(string $origin, bool $accepted, ?int $siteKeyId, bool $reservation): void
    {
        $now = $this->clock->nowDb();
        $origin = mb_substr(strtolower($origin), 0, 120);
        Database::run($this->pdo, 'INSERT INTO web_traffic (day, origin, accepted, rejected, reservations, site_key_id, last_at, last_key_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?) AS new
            ON DUPLICATE KEY UPDATE accepted = web_traffic.accepted + new.accepted, rejected = web_traffic.rejected + new.rejected,
                reservations = web_traffic.reservations + new.reservations, site_key_id = COALESCE(new.site_key_id, web_traffic.site_key_id),
                last_at = new.last_at, last_key_at = COALESCE(new.last_key_at, web_traffic.last_key_at)', [
            $this->clock->local()->format('Y-m-d'), $origin, $accepted ? 1 : 0, $accepted ? 0 : 1, $reservation ? 1 : 0,
            $siteKeyId, $now, $siteKeyId === null ? null : $now,
        ]);
        if ($siteKeyId !== null) {
            Database::run($this->pdo, 'UPDATE site_keys SET last_used_at = ?, last_origin = ? WHERE id = ?', [$now, $origin, $siteKeyId]);
        }
    }

    /** @return array<string, mixed> */
    public function status(): array
    {
        $today = $this->clock->local()->format('Y-m-d');
        $rows = Database::all($this->pdo, 'SELECT origin, accepted, rejected, reservations, last_at, last_key_at FROM web_traffic WHERE day = ? ORDER BY last_at DESC', [$today]);
        $last = Database::run($this->pdo, 'SELECT origin, last_at FROM web_traffic WHERE accepted > 0 ORDER BY last_at DESC LIMIT 1')->fetch(\PDO::FETCH_ASSOC);
        $activeKeys = (int) Database::run($this->pdo, 'SELECT COUNT(*) FROM site_keys WHERE revoked_at IS NULL')->fetchColumn();
        $mode = $this->settings->get('web_mode');
        $accepted = array_sum(array_map(static fn(array $r): int => (int) $r['accepted'], $rows));

        return [
            'mode' => $mode,
            // shipped = the bundled web on this install's own domain: nothing to connect unless keys exist.
            'state' => match (true) {
                $activeKeys === 0 || SettingsService::list($this->settings->get('allowed_origins')) === [] => $mode === 'shipped' ? 'not_needed' : 'not_set_up',
                $last === false => 'waiting',
                default => 'connected',
            },
            'lastRequestAt' => $last === false ? null : self::iso((string) $last['last_at']),
            'lastOrigin' => $last === false ? null : (string) $last['origin'],
            'today' => [
                'accepted' => $accepted,
                'rejected' => array_sum(array_map(static fn(array $r): int => (int) $r['rejected'], $rows)),
                'reservations' => array_sum(array_map(static fn(array $r): int => (int) $r['reservations'], $rows)),
            ],
            'origins' => array_map(static fn(array $r): array => [
                'origin' => (string) $r['origin'],
                'accepted' => (int) $r['accepted'],
                'rejected' => (int) $r['rejected'],
                'reservations' => (int) $r['reservations'],
                'lastAt' => self::iso((string) $r['last_at']),
            ], $rows),
        ];
    }

    /**
     * «Zkontrolovat propojení»: did a call with a valid site key come from this page's origin in
     * the last 24 hours?
     *
     * @return array{ok: bool, origin: string, allowed: bool, lastKeyAt: string|null}
     */
    public function check(string $origin): array
    {
        $since = $this->clock->now()->modify('-24 hours')->format('Y-m-d H:i:s');
        $last = Database::run($this->pdo, 'SELECT MAX(last_key_at) FROM web_traffic WHERE origin = ? AND last_key_at >= ?', [$origin, $since])->fetchColumn();
        $allowed = in_array($origin, SettingsService::list($this->settings->get('allowed_origins')), true);

        return ['ok' => is_string($last) && $allowed, 'origin' => $origin, 'allowed' => $allowed, 'lastKeyAt' => is_string($last) ? self::iso($last) : null];
    }

    private static function iso(string $utc): string
    {
        return (new \DateTimeImmutable($utc, new \DateTimeZone('UTC')))->format(DATE_ATOM);
    }
}
