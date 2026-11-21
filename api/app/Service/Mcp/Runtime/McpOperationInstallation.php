<?php

namespace App\Service\Mcp\Runtime;

use Illuminate\Contracts\Container\Container;
use LogicException;

final readonly class McpOperationInstallation
{
    /**
     * @param list<McpReadAdapter> $reads
     * @param array<string, McpOperationRecordContract> $records
     * @param array<class-string, object> $canonical
     */
    public function __construct(
        public McpOperationToolRegistry $registry,
        public array $reads,
        public array $records,
        private array $canonical,
        private McpOperationConfiguration $configuration,
        private string $signature,
    ) {
    }

    public function admissionsEnabled(): bool
    {
        return $this->configuration->admissionsEnabled();
    }

    public function assertCurrent(Container $container): void
    {
        if (! hash_equals($this->signature, $this->configuration->signature())) {
            throw new LogicException('MCP operation installation changed; restart with a consistent configuration.');
        }
        foreach ($this->canonical as $class => $instance) {
            if (! $container->bound($class) || $container->make($class) !== $instance) {
                throw new LogicException('MCP operation installation lost a canonical binding.');
            }
        }
        foreach ($this->registry->all() as $binding) {
            if ($this->registry->registered($binding->operation->id, $binding->operation->version) !== $binding) {
                throw new LogicException('MCP operation installation lost a registered native format.');
            }
        }
    }
}
