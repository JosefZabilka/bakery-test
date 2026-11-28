<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\AppFactory;
use Bakery\Auth\RoleSync;
use Bakery\Services;
use Bakery\Support\Config;
use Bakery\Support\Database;
use Bakery\Tests\Support\FakeMailer;
use Bakery\Tests\Support\FrozenClock;
use PHPUnit\Framework\TestCase;
use Psr\Http\Message\ResponseInterface;
use Slim\App;
use Slim\Psr7\Factory\ServerRequestFactory;

/**
 * Runs against the DB_TEST_NAME database (migrated with `phinx migrate -e test`).
 * Every test starts from empty tables plus roles and one owner.
 */
abstract class DatabaseTestCase extends TestCase
{
    protected const OWNER_EMAIL = 'majitel@test.cz';
    protected const OWNER_PASSWORD = 'spravne-heslo-123';

    protected static ?\PDO $sharedPdo = null;
    protected \PDO $pdo;
    protected FrozenClock $clock;
    protected FakeMailer $mailer;
    protected Services $services;
    /** @var App<\Psr\Container\ContainerInterface|null> */
    protected App $app;
    /** @var array<string, string> */
    protected array $cookies = [];

    protected function setUp(): void
    {
        $config = $this->config();
        self::$sharedPdo ??= Database::connect($config, $config->get('DB_TEST_NAME', 'bakery_test'));
        $this->pdo = self::$sharedPdo;
        $this->pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
        foreach (Database::run($this->pdo, 'SHOW TABLES')->fetchAll(\PDO::FETCH_COLUMN) as $table) {
            if ($table !== 'migrations') {
                $this->pdo->exec("TRUNCATE TABLE `{$table}`");
            }
        }
        $this->pdo->exec('SET FOREIGN_KEY_CHECKS = 1');
        RoleSync::run($this->pdo);
        $this->pdo->exec("INSERT INTO settings (`key`, `value`) VALUES ('shop_name', 'Pekárna U Lípy'), ('address', 'Lipová 12'), ('phone', '+420 601 234 567'), ('web_url', 'https://pekarnaulipy.cz'),
            ('shop_name_genitive', 'Pekárny U Lípy'), ('shop_name_locative', 'Pekárně U Lípy')");

        $this->clock = new FrozenClock('2026-11-27 10:00:00');
        $this->mailer = new FakeMailer();
        $this->services = new Services($config, $this->pdo, $this->clock, $this->mailer);
        $this->app = AppFactory::create($this->services);
        $this->cookies = [];
        $this->createStaff(self::OWNER_EMAIL, self::OWNER_PASSWORD, 'majitel');
    }

    protected function config(): Config
    {
        return Config::load(dirname(__DIR__, 2))->with([
            'APP_ENV' => 'test',
            'ALLOWED_ORIGINS' => 'http://localhost:5181',
            'ADMIN_URL' => 'http://localhost:5181/admin',
            'WEB_URL' => 'http://localhost:5180',
            'ORDER_LINK_SECRET' => 'test-secret-0123456789-abcdefghijklmnopqrstuvwxyz',
            'ORDER_LINK_KEY_ID' => 'k1',
            'MEDIA_DIR' => sys_get_temp_dir() . '/bakery-test-media',
            'EXPORT_DIR' => sys_get_temp_dir() . '/bakery-test-exports',
            // The dev .env may shorten the undo delay for demos; tests use the real default.
            'E08_DELAY_MINUTES' => '15',
            'E04_DELAY_MINUTES' => '2',
            'MAIL_HOST' => '127.0.0.1',
        ]);
    }

    protected function createStaff(string $email, string $password, string $role, string $status = 'active'): int
    {
        $roleId = (int) Database::run($this->pdo, 'SELECT id FROM roles WHERE slug = ' . $this->pdo->quote($role))->fetchColumn();
        $this->pdo->prepare('INSERT INTO staff_users (email, name, password_hash, role_id, status, created_at) VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP())')
            ->execute([$email, 'Test ' . $role, password_hash($password, PASSWORD_ARGON2ID), $roleId, $status]);

        return (int) $this->pdo->lastInsertId();
    }

    /**
     * Sends a request through the app with the cookie jar; unsafe methods get the CSRF header.
     *
     * @param array<string, mixed>|null $body
     * @param array<string, string> $headers
     */
    protected function request(string $method, string $path, ?array $body = null, array $headers = [], bool $withCsrf = true): ResponseInterface
    {
        $request = (new ServerRequestFactory())->createServerRequest($method, 'http://localhost' . $path, ['REMOTE_ADDR' => '10.0.0.1'])
            ->withCookieParams($this->cookies);
        if ($withCsrf && !in_array($method, ['GET', 'HEAD'], true)) {
            if (!isset($this->cookies['bakery_csrf'])) {
                $this->request('GET', '/api/v1/csrf');
                $request = $request->withCookieParams($this->cookies);
            }
            $request = $request->withHeader('X-CSRF-Token', $this->cookies['bakery_csrf']);
        }
        foreach ($headers as $name => $value) {
            $request = $request->withHeader($name, $value);
        }
        if ($body !== null) {
            $request = $request->withHeader('Content-Type', 'application/json');
            $request->getBody()->write((string) json_encode($body));
        }
        $response = $this->app->handle($request);
        foreach ($response->getHeader('Set-Cookie') as $line) {
            [$pair] = explode(';', $line, 2);
            [$name, $value] = explode('=', $pair, 2);
            if ($value === '' || str_contains($line, 'Max-Age=0')) {
                unset($this->cookies[$name]);
            } else {
                $this->cookies[$name] = rawurldecode($value);
            }
        }

        return $response;
    }

    /** @return array<string, mixed> */
    protected function json(ResponseInterface $response): array
    {
        $data = json_decode((string) $response->getBody(), true);

        return is_array($data) ? $data : [];
    }

    protected function login(string $email = self::OWNER_EMAIL, string $password = self::OWNER_PASSWORD, bool $remember = false): ResponseInterface
    {
        return $this->request('POST', '/api/v1/admin/auth/login', ['email' => $email, 'password' => $password, 'remember' => $remember]);
    }

    protected function countRows(string $sql): int
    {
        return (int) Database::run($this->pdo, $sql)->fetchColumn();
    }
}
