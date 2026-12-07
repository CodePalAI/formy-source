<?php

namespace App\Service\Mcp\Runtime;

use App\Mcp\Tools\LedgerOperationTool;
use App\Mcp\Tools\OperationRecordTool;
use App\Mcp\Tools\ReadOperationTool;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Contracts\Grant;
use LogicException;

final readonly class McpRuntimeCatalog
{
    public function __construct(
        private McpReadRegistry $reads,
        private McpOperationPolicies $policies,
        private McpRuntimeLimits $limits,
        private ?McpOperationInstallation $operations = null,
    ) {
    }

    /** @return list<McpReadBinding> Retain unready bindings, never a missing or substituted policy. */
    public function discoveryBindings(): array
    {
        return array_values(array_filter($this->reads->all(), fn (McpReadBinding $binding): bool =>
            $this->policies->has($binding->operation->id)
            && $this->policies->forOperation($binding->operation->id) === $binding->policy));
    }

    /**
     * @param array<string, bool> $nativeVisibility Evaluated before the caller's legacy credential locks.
     * @return list<array<string, mixed>> Caller holds current credential authority.
     */
    public function descriptors(McpCredentialContext $credential, array $nativeVisibility): array
    {
        $nativeIds = [];
        foreach ($this->discoveryBindings() as $binding) {
            if ($binding->adapter instanceof McpEntitledReadAdapter && $binding->adapter->requiresNativeDiscovery()) {
                $id = $binding->operation->id;
                if (! array_key_exists($id, $nativeVisibility) || ! is_bool($nativeVisibility[$id])) {
                    throw McpRuntimeFailure::unavailable();
                }
                $nativeIds[] = $id;
            }
        }
        if (array_diff(array_keys($nativeVisibility), $nativeIds) !== []) {
            throw McpRuntimeFailure::unavailable();
        }
        $tools = [];
        foreach ($this->reads->ready($this->policies) as $binding) {
            $visible = $binding->adapter instanceof McpEntitledReadAdapter && $binding->adapter->requiresNativeDiscovery()
                ? $nativeVisibility[$binding->operation->id]
                : $binding->adapter->discoverable($credential);
            if ($visible) {
                $descriptor = (new ReadOperationTool(
                    $binding->operation->plannedTool,
                    $binding->adapter->operation(),
                    $binding->schema,
                ))->toArray();
                $this->append($tools, $descriptor);
            }
        }
        foreach ($this->operationTools($credential) as $tool) {
            $this->append($tools, $tool->toArray());
        }
        if ($this->canReadRecords($credential)) {
            foreach ($this->operations->records as $contract) {
                $this->append($tools, (new OperationRecordTool($contract, $this->limits))->toArray());
            }
        }
        ksort($tools);

        return array_values($tools);
    }

    public function operation(string $name, McpCredentialContext $credential): ?LedgerOperationTool
    {
        return $this->operationTools($credential)[$name] ?? null;
    }

    public function record(string $name, McpCredentialContext $credential): ?McpOperationRecordContract
    {
        return $this->canReadRecords($credential) ? ($this->operations->records[$name] ?? null) : null;
    }

    /** @return array<string, LedgerOperationTool> */
    private function operationTools(McpCredentialContext $credential): array
    {
        return $this->operations !== null && $this->operations->admissionsEnabled()
            ? $this->operations->registry->visible($credential) : [];
    }

    private function canReadRecords(McpCredentialContext $credential): bool
    {
        if ($this->operations === null || ! in_array(Grant::JobsRead->value, $credential->scopeCeiling(), true)) {
            return false;
        }
        $selection = $credential->grants()->selection();
        if (in_array(Grant::JobsRead->value, $selection['account_grants'], true)) {
            return true;
        }
        foreach ($selection['workspaces'] as $workspace) {
            if (in_array(Grant::JobsRead->value, $workspace['grants'], true)) {
                return true;
            }
        }

        return false;
    }

    private function append(array &$tools, array $descriptor): void
    {
        $name = $descriptor['name'];
        if (isset($tools[$name])) {
            throw new LogicException('MCP runtime tool names must be unique across native reads, operations and records.');
        }
        $tools[$name] = $descriptor;
    }
}
