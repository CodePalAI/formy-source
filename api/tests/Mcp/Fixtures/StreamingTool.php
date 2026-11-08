<?php

namespace Tests\Mcp\Fixtures;

use Generator;
use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\Server\Tool;

class StreamingTool extends Tool
{
    protected string $name = 'fixture_stream';

    public function handle(Request $request): Generator
    {
        yield Response::notification('notifications/progress', [
            'progressToken' => $request->meta()['progressToken'] ?? 'fixture-progress',
            'progress' => 1,
            'total' => 1,
        ]);

        yield Response::structured(['complete' => true]);
    }
}
