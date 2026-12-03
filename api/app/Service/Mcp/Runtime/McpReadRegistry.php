<?php

namespace App\Service\Mcp\Runtime;

use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Contracts\Classification;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Contracts\Risk;
use App\Service\Mcp\Schemas\CursorCodec;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use App\Service\Mcp\Schemas\SafeContractValidator;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\NativeEntitlementCapabilities;
use LogicException;

final readonly class McpReadRegistry
{
    /** @var array<string, McpReadBinding> */
    private array $bindings;

    /** @param list<McpReadAdapter> $adapters */
    public function __construct(OperationRegistry $operations, OperationSchemaRegistry $schemas, SafeContractValidator $contracts, array $adapters, ?CursorCodec $cursorCodec = null)
    {
        if (!array_is_list($adapters)) {
            throw new LogicException('MCP read adapters must be a list.');
        }
        $bindings = [];
        $seen = [];
        foreach ($adapters as $adapter) {
            if (!$adapter instanceof McpReadAdapter) {
                throw new LogicException('MCP read registration requires typed adapters.');
            }
            $operation = $operations->get($adapter->operation()->value);
            if ($operation->id !== $adapter->operation()->value || isset($seen[$operation->id])
                || $operation->classification !== Classification::Direct || $operation->plannedTool === null
                || $operation->availability === 'disabled_in_checkout'
                || $operation->semantics->risk !== Risk::Read || $operation->semantics->mutates
                || $operation->semantics->provider !== 'none' || $operation->semantics->job !== 'none') {
                throw new LogicException('MCP read adapters require unique direct local read contracts.');
            }
            $seen[$operation->id] = true;
            $schema = $schemas->all()[$operation->id] ?? null;
            if ($schema === null) {
                continue;
            }
            if ($schema->operationId !== $operation->id || $schema->version !== $operation->version
                || array_diff($schema->variants, $operation->variants) !== []
                || $schema->input->type !== 'object' || array_keys($schema->output->cases) !== ['read']) {
                throw new LogicException('MCP read contracts must match their canonical operation.');
            }
            if ($adapter->operation()->paginated() && $cursorCodec === null) {
                continue;
            }
            $policy = $adapter instanceof McpEntitledReadAdapter
                ? new McpEntitledReadPolicy($adapter, $contracts, $schema->requiresFields)
                : new McpReadPolicy($adapter, $contracts, $schema->requiresFields);
            $bindings[$operation->id] = new McpReadBinding($operation, $schema, $adapter, $policy);
        }
        ksort($bindings);
        $this->bindings = $bindings;
    }

    /** @return array<string, McpReadBinding> */
    public function all(): array
    {
        return $this->bindings;
    }

    /** @return list<McpReadBinding> */
    public function ready(McpOperationPolicies $policies): array
    {
        return array_values(array_filter($this->bindings, static fn (McpReadBinding $binding): bool =>
            $binding->adapter->ready()
            && (! $binding->adapter instanceof McpEntitledReadAdapter
                || ! $binding->adapter->requiresNativeDiscovery()
                || app(NativeEntitlementCapabilities::class)->supports(EntitlementProfile::WorkspaceRead))
            && $policies->has($binding->operation->id)
            && $policies->forOperation($binding->operation->id) === $binding->policy));
    }

    public function tool(string $name, McpOperationPolicies $policies): ?McpReadBinding
    {
        foreach ($this->ready($policies) as $binding) {
            if ($binding->operation->plannedTool === $name) {
                return $binding;
            }
        }

        return null;
    }
}
