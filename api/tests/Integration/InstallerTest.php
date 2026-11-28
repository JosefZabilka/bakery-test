<?php

declare(strict_types=1);

namespace Bakery\Tests\Integration;

use Bakery\Install\Installer;

final class InstallerTest extends DatabaseTestCase
{
    public function testACompleteConfigWithMysql8HasNoProblems(): void
    {
        $config = $this->config();
        $config = $config->with([
            'DB_NAME' => $config->get('DB_TEST_NAME', 'bakery_test'),
            'WEB_URL' => 'https://pekarna.example',
            'ADMIN_URL' => 'https://pekarna.example/admin',
            'ALLOWED_ORIGINS' => 'https://pekarna.example',
            'OWNER_EMAIL' => 'majitel@pekarna.example',
            'ORDER_LINK_SECRET' => str_repeat('s', 32),
            'APP_KEY' => 'base64:' . base64_encode(str_repeat('k', 32)),
            'MEDIA_DIR' => sys_get_temp_dir(),
            'EXPORT_DIR' => sys_get_temp_dir(),
        ]);

        self::assertSame([], (new Installer($config, dirname(__DIR__, 2)))->problems());
    }
}
