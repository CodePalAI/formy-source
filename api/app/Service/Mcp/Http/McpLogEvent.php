<?php

namespace App\Service\Mcp\Http;

use Illuminate\Http\Request;
use Illuminate\Support\Str;
use JsonSerializable;
use LogicException;
use Throwable;

final readonly class McpLogEvent implements JsonSerializable
{
    private function __construct(public string $message, private array $metadata)
    {
    }

    public static function diagnostic(Request $request): self
    {
        return new self('MCP diagnostic.', self::requestMetadata($request));
    }

    public static function failure(Request $request, Throwable $exception, int $status): self
    {
        return new self('MCP request failed.', [
            ...self::requestMetadata($request),
            ...self::exceptionMetadata($exception),
            'http_status' => $status >= 400 && $status <= 599 ? $status : 500,
        ]);
    }

    public static function executionDiagnostic(?Request $request = null): self
    {
        return new self('MCP diagnostic.', [
            'error_reference' => $request !== null && McpRequestScope::endpoint($request) !== null
                ? McpRequestScope::errorReference($request)
                : (string) Str::uuid(),
            'endpoint' => 'worker',
        ]);
    }

    public static function executionFailure(self $context, Throwable $exception): self
    {
        if (($context->metadata['endpoint'] ?? null) !== 'worker') {
            throw new LogicException('MCP execution diagnostics require an execution context.');
        }

        return new self('MCP execution failed.', [
            'error_reference' => $context->metadata['error_reference'],
            'endpoint' => 'worker',
            ...self::exceptionMetadata($exception),
        ]);
    }

    public static function executionConfigurationFailure(self $event): self
    {
        return new self('MCP execution privacy configuration failed.', [
            ...$event->metadata,
            'privacy_configuration' => 'trace_arguments',
        ]);
    }

    public function jsonSerialize(): array
    {
        return $this->metadata;
    }

    private static function requestMetadata(Request $request): array
    {
        return [
            'error_reference' => McpRequestScope::errorReference($request),
            'endpoint' => McpRequestScope::endpoint($request),
        ];
    }

    private static function exceptionMetadata(Throwable $exception): array
    {
        return [
            'exception_type' => preg_match('/^[A-Za-z_\\\\][A-Za-z0-9_\\\\]*$/D', $exception::class)
                ? $exception::class
                : 'Throwable',
            'source' => basename($exception->getFile()),
            'line' => $exception->getLine(),
        ];
    }
}
