<?php

namespace Tests\Mcp\Fixtures;

use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Tool;

class InvalidOutputTool extends Tool
{
    protected string $name = 'fixture_invalid_output';

    public function outputSchema(JsonSchema $schema): array
    {
        return ['success' => $schema->boolean()->required()];
    }

    public function handle(): ResponseFactory
    {
        // This deliberately violates the published schema; it is never a real tool.
        return Response::structured(['success' => 'not-a-boolean']);
    }
}
