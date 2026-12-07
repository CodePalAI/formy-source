<?php

namespace Tests\Mcp\Fixtures;

use Laravel\Mcp\Server;

class ProtocolServer extends Server
{
    protected string $name = 'Formy protocol qualification fixture';

    protected string $version = '1.0.0-test';

    protected string $instructions = 'Synthetic protocol fixtures only. No Formy operations.';

    protected array $capabilities = [
        self::CAPABILITY_TOOLS => ['listChanged' => false],
    ];

    protected array $tools = [
        EchoTool::class,
        StreamingTool::class,
        ConditionalTool::class,
        UnvalidatedSchemaTool::class,
        InvalidOutputTool::class,
        ErrorTool::class,
    ];

    public int $defaultPaginationLength = 2;

    public int $maxPaginationLength = 3;

    protected function boot(): void
    {
        $this->supportedProtocolVersion = config('mcp.formy.protocol.request_versions');
    }
}
