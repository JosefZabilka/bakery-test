<?php

declare(strict_types=1);

namespace Bakery\Support;

/**
 * Which database server the API talks to and what it can do. Production hosts run either
 * MySQL or MariaDB; the SQL of the app sticks to what both support (no row aliases in
 * upserts, no utf8mb4_0900_* collations), and the few optional features are switched here.
 */
final class DatabaseServer
{
    public const MIN_MYSQL = '5.7.8';
    public const MIN_MARIADB = '10.3.0';

    /** Accent- and case-insensitive collation present on MySQL 5.7+, 8.x and MariaDB 10.x/11.x. */
    public const SEARCH_COLLATION = 'utf8mb4_unicode_520_ci';

    /** @var \WeakMap<\PDO, self>|null */
    private static ?\WeakMap $cache = null;

    private function __construct(
        public readonly string $raw,
        public readonly bool $mariaDb,
        public readonly string $version,
    ) {}

    /** From the text of SELECT VERSION(), e.g. "8.4.3", "10.3.39-MariaDB-1:10.3.39+maria~ubu2004", "5.5.5-10.6.18-MariaDB-log". */
    public static function fromVersion(string $raw): self
    {
        $mariaDb = stripos($raw, 'mariadb') !== false;
        // Old replication-compatible MariaDB builds prefix the real version with "5.5.5-".
        $text = $mariaDb ? (string) preg_replace('/^5\.5\.5-/', '', $raw) : $raw;
        $version = preg_match('/^\d+\.\d+(\.\d+)?/', $text, $m) === 1 ? $m[0] : '0.0.0';

        return new self($raw, $mariaDb, $version);
    }

    public static function of(\PDO $pdo): self
    {
        self::$cache ??= new \WeakMap();

        return self::$cache[$pdo] ??= self::fromVersion((string) Database::run($pdo, 'SELECT VERSION()')->fetchColumn());
    }

    public function name(): string
    {
        return ($this->mariaDb ? 'MariaDB ' : 'MySQL ') . $this->version;
    }

    public function isSupported(): bool
    {
        return version_compare($this->version, $this->mariaDb ? self::MIN_MARIADB : self::MIN_MYSQL, '>=');
    }

    /** FOR UPDATE SKIP LOCKED: MySQL 8.0.1+, MariaDB 10.6+. Without it parallel workers wait for each other instead. */
    public function supportsSkipLocked(): bool
    {
        return version_compare($this->version, $this->mariaDb ? '10.6.0' : '8.0.1', '>=');
    }

    /** Row lock clause for job queues: parallel workers skip each other's rows where the server can. */
    public function lockForClaim(): string
    {
        return $this->supportsSkipLocked() ? 'FOR UPDATE SKIP LOCKED' : 'FOR UPDATE';
    }

    /** Czech reason why the server is too old, or null when it is supported. */
    public function problem(): ?string
    {
        if ($this->isSupported()) {
            return null;
        }

        return 'Databáze je ' . $this->name() . '. Aplikace potřebuje MySQL ' . self::MIN_MYSQL . ' nebo novější (doporučujeme 8.0/8.4), '
            . 'nebo MariaDB ' . substr(self::MIN_MARIADB, 0, -2) . ' nebo novější. '
            . (!$this->mariaDb && version_compare($this->version, '5.7', '<')
                ? 'MySQL ' . $this->version . ' neumí sloupce typu JSON a od roku 2021 nedostává bezpečnostní opravy. '
                : '')
            . 'Požádejte hosting o novější databázi (většina nabízí MySQL 8 nebo MariaDB 10.6+ v administraci hostingu) a instalaci spusťte znovu.';
    }
}
