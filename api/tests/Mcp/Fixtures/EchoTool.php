<?php

namespace Tests\Mcp\Fixtures;

use Illuminate\Contracts\JsonSchema\JsonSchema;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\ResponseFactory;
use Laravel\Mcp\Server\Tool;
use Laravel\Mcp\Server\Tools\Annotations\IsDestructive;
use Laravel\Mcp\Server\Tools\Annotations\IsIdempotent;
use Laravel\Mcp\Server\Tools\Annotations\IsOpenWorld;
use Laravel\Mcp\Server\Tools\Annotations\IsReadOnly;

#[IsReadOnly]
#[IsDestructive(false)]
#[IsIdempotent]
#[IsOpenWorld(false)]
class EchoTool extends Tool
{
    protected string $name = 'fixture_echo';

    protected string $description = 'Return a bounded synthetic string without side effects.';

    public function schema(JsonSchema $schema): array
    {
        return ['message' => $schema->string()->max(80)->required()];
    }

    public function outputSchema(JsonSchema $schema): array
    {
        return [
            'echo' => $schema->string()->required(),
            'length' => $schema->integer()->min(0)->required(),
        ];
    }

    public function handle(Request $request): ResponseFactory
    {
        $input = $request->validate(['message' => ['required', 'string', 'max:80']]);

        return Response::structured([
            'echo' => $input['message'],
            'length' => mb_strlen($input['message']),
        ]);
    }
}
