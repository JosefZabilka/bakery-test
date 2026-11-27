<?php

declare(strict_types=1);

namespace Bakery\Http;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;

final class Json
{
    public static function respond(ResponseInterface $response, mixed $data, int $status = 200): ResponseInterface
    {
        $response->getBody()->write((string) json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR));

        return $response->withStatus($status)
            ->withHeader('Content-Type', 'application/json; charset=utf-8')
            ->withHeader('Cache-Control', 'no-store');
    }

    /** @return array<string, mixed> */
    public static function body(ServerRequestInterface $request): array
    {
        $body = $request->getParsedBody();
        if (!is_array($body)) {
            throw new ApiError(400, 'invalid_json', 'Požadavek nemá platný JSON.');
        }

        return $body;
    }

    /** @param array<string, mixed> $body */
    public static function string(array $body, string $key, int $max = 1000): string
    {
        $value = $body[$key] ?? '';
        if (!is_string($value)) {
            return '';
        }

        return mb_substr(trim($value), 0, $max);
    }

    public static function ip(ServerRequestInterface $request): string
    {
        $ip = $request->getServerParams()['REMOTE_ADDR'] ?? '';

        return is_string($ip) && $ip !== '' ? $ip : '0.0.0.0';
    }
}
