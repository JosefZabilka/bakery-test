<?php

declare(strict_types=1);

require dirname(__DIR__) . '/vendor/autoload.php';

date_default_timezone_set('Europe/Prague');

// Expected error logs (mail retries) stay out of the test output.
ini_set('error_log', getenv('TEST_ERROR_LOG') ?: '/dev/null');
