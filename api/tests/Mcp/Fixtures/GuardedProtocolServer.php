<?php

namespace Tests\Mcp\Fixtures;

use App\Service\Mcp\Transport\GuardedMcpServer;
use Laravel\Mcp\Enums\CacheScope;
use Laravel\Mcp\Server\Attributes\Cacheable;

class GuardedProtocolServer extends GuardedMcpServer
{
    protected string $name = 'Formy guarded transport fixture';

    protected string $version = '1.0.0-test';

    protected string $instructions = 'Synthetic HTTP boundary qualification, not a deployed Formy server.';

    protected array $tools = [
        EchoTool::class,
        StreamingTool::class,
        ConditionalTool::class,
        ErrorTool::class,
    ];

    protected function boot(): void
    {
        if (app()->bound('mcp.fixture.catalogue')) {
            $this->tools = app('mcp.fixture.catalogue');
        }
    }

    protected function cacheHints(): array
    {
        return [
            'tools/list' => new Cacheable(ttlMs: 60_000, scope: CacheScope::Public),
        ];
    }
}
