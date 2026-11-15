<?php

namespace Tests\Mcp\Fixtures;

use Laravel\Mcp\Request;
use Laravel\Mcp\Response;
use Laravel\Mcp\Server\Tool;

class ConditionalTool extends Tool
{
    public const ALLOWED_EMAIL = 'visible-mcp-fixture@example.test';

    protected string $name = 'fixture_conditional';

    public function shouldRegister(Request $request): bool
    {
        return $request->user('api')?->email === self::ALLOWED_EMAIL;
    }

    public function handle(): Response
    {
        return Response::text('conditional-fixture-result');
    }
}
