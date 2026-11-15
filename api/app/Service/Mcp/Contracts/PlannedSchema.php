<?php

namespace App\Service\Mcp\Contracts;

/**
 * A schema obligation, NOT a JSON Schema accepted by a runnable tool.
 * Bounded domain schemas/projections are owned by mcp-safe-contracts.
 */
final readonly class PlannedSchema
{
    /** @return list<string> */
    public static function profiles(string $direction): array
    {
        return match ($direction) {
            'input' => ['query', 'object', 'new_form', 'draft_changes', 'configuration', 'selection', 'send', 'upload', 'preview', 'continuation', 'operation', 'none'],
            'output' => ['page', 'object', 'saved', 'approval', 'job', 'artifact', 'validation', 'continuation', 'none'],
            default => throw new \InvalidArgumentException("Unknown schema direction [{$direction}]."),
        };
    }

    /** @param list<string> $requirements */
    public function __construct(
        public string $id,
        public string $profile,
        public array $requirements,
        public string $state = 'planned',
    ) {
    }
}
