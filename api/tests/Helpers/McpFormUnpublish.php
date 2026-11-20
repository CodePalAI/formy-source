<?php

namespace Tests\Helpers;

use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Mcp\Schemas\FormsLifecycle\UnpublishSchemas;
use Closure;
use stdClass;

final class McpFormUnpublish
{
    public static function configure(): void
    {
        McpFormLifecycle::configure();
    }

    public static function fixture(array|Closure|null $fields = null, bool $operationRead = true, array $formAttributes = []): array
    {
        return McpFormLifecycle::fixture($fields, $operationRead, UnpublishSchemas::OPERATION, array_replace([
            'visibility' => 'public', 'published_at' => now()->subDay(),
        ], $formAttributes));
    }

    public static function arguments(array $fixture, array $overrides = []): stdClass
    {
        return McpFormLifecycle::arguments($fixture, array_replace(['variant' => 'draft'], $overrides));
    }

    public static function start(array $fixture, stdClass $arguments): stdClass
    {
        return app(OperationLedger::class)->startDurable(
            $fixture['context'],
            UnpublishSchemas::OPERATION,
            $arguments,
            $arguments->idempotency_key,
        );
    }
}
