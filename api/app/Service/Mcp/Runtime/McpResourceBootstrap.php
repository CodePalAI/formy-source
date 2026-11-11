<?php

namespace App\Service\Mcp\Runtime;

use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Schemas\CursorCodec;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use App\Service\Mcp\Submissions\SubmissionReadModule;
use App\Service\Mcp\Transport\McpToolCallHandler;
use Illuminate\Contracts\Container\Container;
use LogicException;

final readonly class McpResourceBootstrap
{
    public function __construct(private Container $container, private McpResourceConfiguration $configuration)
    {
    }

    public function register(): void
    {
        $installed = $this->container->bound(McpOperationInstallation::class)
            ? $this->container->make(McpOperationInstallation::class) : null;
        $installed?->assertCurrent($this->container);
        foreach ([OperationRegistry::class, OperationSchemaRegistry::class] as $required) {
            if (! $this->container->bound($required)) {
                throw new LogicException('MCP resource requires the canonical application registries.');
            }
        }
        if ($this->container->bound(McpReadRegistry::class)) {
            if (! $this->container->bound(McpToolCallHandler::class) || ! $this->container->bound(CursorCodec::class)
                || ! $this->container->bound(McpRuntimeCatalog::class)) {
                throw new LogicException('MCP resource registration is incomplete.');
            }

            return;
        }

        $codec = $this->configuration->cursorCodec();
        $this->container->instance(CursorCodec::class, $codec);
        McpRuntimeRegistration::register($this->container, [
            ...SubmissionReadModule::adapters($this->container),
            ...($installed?->reads ?? []),
        ]);
    }
}
