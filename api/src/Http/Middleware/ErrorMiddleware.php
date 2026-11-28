<?php

declare(strict_types=1);

namespace Bakery\Http\Middleware;

use Bakery\Http\ApiError;
use Bakery\Http\Json;
use Psr\Http\Message\ResponseFactoryInterface;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\MiddlewareInterface;
use Psr\Http\Server\RequestHandlerInterface;
use Slim\Exception\HttpMethodNotAllowedException;
use Slim\Exception\HttpNotFoundException;

/** Turns every exception into a JSON error; unexpected ones are logged, never shown. */
final class ErrorMiddleware implements MiddlewareInterface
{
    public function __construct(
        private readonly ResponseFactoryInterface $responses,
        private readonly bool $debug,
    ) {}

    public function process(ServerRequestInterface $request, RequestHandlerInterface $handler): ResponseInterface
    {
        try {
            return $handler->handle($request);
        } catch (ApiError $e) {
            $error = ['code' => $e->errorCode, 'message' => $e->getMessage()] + $e->extra;
            if ($e->fields !== []) {
                $error['fields'] = $e->fields;
            }
            $response = Json::respond($this->responses->createResponse(), ['error' => $error], $e->status);
            foreach ($e->headers as $name => $value) {
                $response = $response->withHeader($name, $value);
            }

            return $response;
        } catch (HttpNotFoundException) {
            return $this->error(404, 'not_found', 'Nenalezeno.');
        } catch (HttpMethodNotAllowedException) {
            return $this->error(405, 'method_not_allowed', 'Metoda není povolena.');
        } catch (\Throwable $e) {
            error_log(sprintf('[api] %s: %s in %s:%d', $e::class, $e->getMessage(), $e->getFile(), $e->getLine()));
            $message = $this->debug ? $e->getMessage() : 'Něco se pokazilo. Zkuste to prosím znovu.';

            return $this->error(500, 'server_error', $message);
        }
    }

    private function error(int $status, string $code, string $message): ResponseInterface
    {
        return Json::respond($this->responses->createResponse(), ['error' => ['code' => $code, 'message' => $message]], $status);
    }
}
