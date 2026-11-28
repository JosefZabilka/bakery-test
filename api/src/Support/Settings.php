<?php

declare(strict_types=1);

namespace Bakery\Support;

/** Key/value shop settings (name, address, phone, sender…). */
final class Settings
{
    /** @var array<string, string>|null */
    private ?array $cache = null;

    public function __construct(private readonly \PDO $pdo) {}

    public function get(string $key, string $default = ''): string
    {
        if ($this->cache === null) {
            $this->cache = array_map('strval', Database::run($this->pdo, 'SELECT `key`, `value` FROM settings')->fetchAll(\PDO::FETCH_KEY_PAIR));
        }

        return $this->cache[$key] ?? $default;
    }

    /** @return array{shopName: string, address: string, phone: string, webUrl: string} */
    public function shop(): array
    {
        return [
            'shopName' => $this->get('shop_name', 'Pekárna U Lípy'),
            'address' => $this->get('address'),
            'phone' => $this->get('phone'),
            'webUrl' => $this->get('web_url', 'https://pekarnaulipy.cz'),
        ];
    }
}
