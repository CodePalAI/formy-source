<?php

namespace App\Service\Mcp\Authoring;

use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Observability\McpQueuePayloadGuard;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Runtime\McpOperationTool;
use App\Service\Mcp\Schemas\Authoring\AuthoringPreviewContract;
use App\Service\Mcp\Schemas\AuthoringSchemas;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use Illuminate\Contracts\Container\Container;
use LogicException;

final class DraftAuthoringModule
{
    /** @return list<McpOperationTool> */
    public function register(Container $container): array
    {
        $adapters = $this->canonical($container, OperationAdapters::class);
        $policies = $this->canonical($container, McpOperationPolicies::class);
        $previews = $this->canonical($container, ApprovalPreviewContracts::class);
        $schemas = $this->canonical($container, OperationSchemaRegistry::class);
        $queues = $container->make(McpQueuePayloadGuard::class);
        $tools = [];
        $contracts = [];

        foreach (AuthoringSchemas::OPERATIONS as $operation) {
            $adapter = $container->make(DraftAuthoringAdapter::class, ['operation' => $operation]);
            $policy = $container->make(DraftAuthoringPolicy::class);
            $preview = new AuthoringPreviewContract($operation);
            $schema = $schemas->get($operation);
            if ($adapter->operationId() !== $operation || $schema->operationId !== $operation
                || $adapter->version() !== $schema->version) {
                throw new LogicException('Draft authoring requires exact operation identities and versions.');
            }
            $tools[] = new DraftAuthoringTool($adapter, $policy, $preview, $adapters, $policies, $previews, $schemas, $queues);
            $contracts[$operation] = $preview;
        }

        foreach ([
            OperationAdapters::class => $adapters,
            McpOperationPolicies::class => $policies,
            ApprovalPreviewContracts::class => $previews,
            OperationSchemaRegistry::class => $schemas,
        ] as $class => $dependency) {
            if ($this->canonical($container, $class) !== $dependency) {
                throw new LogicException('Draft authoring dependencies cannot change during construction.');
            }
        }

        // Array-backed registry copies run the real validators without partially installing a module.
        $this->install(clone $adapters, clone $policies, clone $previews, $tools, $contracts);
        $this->install($adapters, $policies, $previews, $tools, $contracts);

        return $tools;
    }

    /**
     * @template T of object
     * @param class-string<T> $class
     * @return T
     */
    private function canonical(Container $container, string $class): object
    {
        if (! $container->bound($class)) {
            throw new LogicException('Draft authoring requires explicitly shared canonical dependencies.');
        }
        $dependency = $container->make($class);
        if (! $dependency instanceof $class) {
            throw new LogicException('Draft authoring requires correctly typed canonical dependencies.');
        }
        if ($container->make($class) !== $dependency) {
            throw new LogicException('Draft authoring requires explicitly shared canonical dependencies.');
        }

        return $dependency;
    }

    /**
     * @param list<DraftAuthoringTool> $tools
     * @param array<string, AuthoringPreviewContract> $contracts
     */
    private function install(
        OperationAdapters $adapters,
        McpOperationPolicies $policies,
        ApprovalPreviewContracts $previews,
        array $tools,
        array $contracts,
    ): void {
        foreach ($tools as $tool) {
            $adapter = $tool->adapter();
            $adapters->register($adapter);
            $policies->register($adapter->operationId(), $tool->policy());
            $previews->register($contracts[$adapter->operationId()]);
        }
    }
}
