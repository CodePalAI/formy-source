<?php

namespace Tests\Mcp\Fixtures;

use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Response;
use Laravel\Mcp\Server\Tool;

class UnvalidatedSchemaTool extends Tool
{
    protected string $name = 'fixture_unvalidated_schema';

    public function schema(JsonSchema $schema): array
    {
        return ['message' => $schema->string()->required()];
    }

    public function handle(): Response
    {
        // Intentionally omits validation to expose the SDK's actual boundary.
        return Response::text('handler-ran-without-validation');
    }
}
