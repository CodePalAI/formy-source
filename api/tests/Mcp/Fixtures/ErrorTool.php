<?php

namespace Tests\Mcp\Fixtures;

use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\Server\Tool;
use RuntimeException;

class ErrorTool extends Tool
{
    protected string $name = 'fixture_error';

    public function schema(JsonSchema $schema): array
    {
        return ['mode' => $schema->string()->enum(['error', 'exception'])->required()];
    }

    public function handle(Request $request): Response
    {
        $input = $request->validate(['mode' => ['required', 'in:error,exception']]);

        if ($input['mode'] === 'exception') {
            throw new RuntimeException('synthetic-sensitive-exception-detail');
        }

        return Response::error('synthetic_denial');
    }
}
