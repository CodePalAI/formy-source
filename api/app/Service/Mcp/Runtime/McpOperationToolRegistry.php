<?php

namespace App\Service\Mcp\Runtime;

use App\Mcp\Tools\LedgerOperationTool;
use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpExecutionPolicy;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Contracts\Classification;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Operations\DurableOperationAdapter;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use App\Service\Mcp\Schemas\Scalars;
use App\Service\Mcp\Schemas\ValueSchema;
use LogicException;

final readonly class McpOperationToolRegistry
{
    /** @var array<string, McpOperationBinding> */
    private array $bindings;

    /** @param list<McpOperationTool> $tools Explicit code-authored candidates; no registration occurs here. */
    public function __construct(
        OperationRegistry $operations,
        OperationSchemaRegistry $schemas,
        private OperationAdapters $adapters,
        private McpOperationPolicies $policies,
        private ApprovalPreviewContracts $previews,
        McpApprovalContinuation $continuations,
        array $tools,
    ) {
        if (! array_is_list($tools)) {
            throw new LogicException('MCP operation exposures must be an explicit list.');
        }
        $bindings = [];
        foreach ($tools as $tool) {
            if (! $tool instanceof McpOperationTool) {
                throw new LogicException('MCP operation exposures must implement their typed contract.');
            }
            $adapter = $tool->adapter();
            $policy = $tool->policy();
            $operation = $operations->get($adapter->operationId());
            $schema = $schemas->all()[$operation->id] ?? null;
            if (isset($bindings[$operation->id])
                || ! in_array($operation->classification, [Classification::Direct, Classification::ApprovalGated], true)
                || ! $operation->semantics->mutates
                || $operation->semantics->idempotency !== 'required'
                || $operation->plannedTool === null
                || $operation->availability === 'disabled_in_checkout'
                || ! in_array(Grant::JobsRead, $operation->authorization->grants, true)
                || $adapter->version() !== $operation->version
                || $schema === null || $schema->version !== $operation->version
                || $schema->operationId !== $operation->id
                || array_diff($schema->variants, $operation->variants) !== []
                || $schema->input->type !== 'object'
                || $schema->input->allowsNull
                || isset($schema->input->properties['operation'])
                || ! in_array('idempotency_key', $schema->input->required, true)
                || ($schema->input->properties['idempotency_key'] ?? null)?->jsonSchema() !== Scalars::uuid()->jsonSchema()) {
                throw new LogicException('MCP operation exposure requires an exact bounded mutation contract and explicit result-read authority.');
            }
            $description = $tool->description();
            if (! mb_check_encoding($description, 'UTF-8') || trim($description) === '' || mb_strlen($description) > 4000) {
                throw new LogicException('MCP operation descriptions must be bounded code-authored text.');
            }
            $result = $tool->resultSchema();
            $bindings[$operation->id] = new McpOperationBinding(
                $operation,
                $schema,
                $tool,
                $adapter,
                $policy,
                new McpOperationOutputContract($operation, $result, $continuations),
                $description,
                self::fingerprint($result),
            );
        }
        ksort($bindings);
        $this->bindings = $bindings;
    }

    /** @return array<string, McpOperationBinding> */
    public function all(): array
    {
        return $this->bindings;
    }

    /** Registered result contracts do not depend on whether new effects are currently ready. */
    public function registered(string $operationId, int $version): ?McpOperationBinding
    {
        $binding = $this->bindings[$operationId] ?? null;
        if ($binding === null || $binding->operation->version !== $version
            || $binding->adapter->operationId() !== $operationId
            || ! $binding->adapter instanceof DurableOperationAdapter
            || ! $binding->policy instanceof McpExecutionPolicy
            || ! $this->adapters->has($operationId, $version)
            || $this->adapters->get($operationId, $version) !== $binding->adapter
            || ! $this->policies->has($operationId)
            || $this->policies->forOperation($operationId) !== $binding->policy
            || ! $this->previews->has($operationId, $version)
            || $binding->tool->adapter() !== $binding->adapter
            || $binding->tool->policy() !== $binding->policy
            || $binding->tool->description() !== $binding->description
            || ! hash_equals($binding->resultSchemaFingerprint, self::fingerprint($binding->tool->resultSchema()))) {
            return null;
        }

        return $binding;
    }

    /** @return list<McpOperationBinding> */
    public function ready(): array
    {
        return array_values(array_filter($this->bindings, fn (McpOperationBinding $binding): bool =>
            $this->registered($binding->operation->id, $binding->operation->version) !== null
            && $binding->tool->ready()));
    }

    /** @return array<string, LedgerOperationTool> Caller must hold fresh credential authority. */
    public function visible(McpCredentialContext $credential): array
    {
        $groups = [];
        foreach ($this->ready() as $binding) {
            if ($binding->tool->discoverable($credential)) {
                $groups[$binding->operation->plannedTool][] = $binding;
            }
        }
        ksort($groups);

        return array_map(static fn (array $bindings): LedgerOperationTool => new LedgerOperationTool($bindings), $groups);
    }

    private static function fingerprint(ValueSchema $schema): string
    {
        return hash('sha256', json_encode($schema->jsonSchema(), JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE));
    }
}
