<?php

namespace Tests\Helpers;

use App\Service\Mcp\Operations\OperationLedger;
use App\Service\Mcp\Schemas\FormsLifecycle\UnpublishSchemas;
use Closure;
use stdClass;

final class McpFormPublish
{
    public static function configure(): void
    {
        McpFormLifecycle::configure();
    }

    public static function fixture(array|Closure|null $fields = null, bool $operationRead = true, array $formAttributes = []): array
    {
        return McpFormLifecycle::fixture($fields, $operationRead, UnpublishSchemas::OPERATION, array_replace([
            'visibility' => 'draft', 'published_at' => null,
        ], $formAttributes));
    }

    public static function arguments(array $fixture, array $overrides = []): stdClass
    {
        return McpFormLifecycle::arguments($fixture, array_replace(['variant' => UnpublishSchemas::PUBLISH], $overrides));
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

    /** @return list<array{id: string, name: string, type: string}> */
    public static function questions(int $count): array
    {
        return array_map(fn (int $i) => [
            'id' => 'question-'.$i, 'name' => 'Question '.$i, 'type' => 'text',
        ], range(1, $count));
    }
}
