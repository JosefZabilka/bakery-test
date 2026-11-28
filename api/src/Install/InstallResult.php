<?php

declare(strict_types=1);

namespace Bakery\Install;

final class InstallResult
{
    public function __construct(public readonly bool $ok, public readonly string $output) {}
}
