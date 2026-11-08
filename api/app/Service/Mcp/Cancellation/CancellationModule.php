<?php

namespace App\Service\Mcp\Cancellation;

use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Control\McpCancellationAuthority;
use App\Service\Mcp\Control\McpCancellationOrigins;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Runtime\McpOperationTool;
use App\Service\Mcp\Schemas\Cancellation\CancellationPreviewContract;
use App\Service\Mcp\Schemas\Cancellation\CancellationSchemas;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\OperationSchema;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use Illuminate\Contracts\Container\Container;
use LogicException;

final class CancellationModule
{
    public function register(Container $container): McpOperationTool
    {
        $registries = [];
        foreach ([OperationRegistry::class, OperationSchemaRegistry::class, OperationAdapters::class, McpOperationPolicies::class, ApprovalPreviewContracts::class] as $class) {
            if (! $container->bound($class)) {
                throw new LogicException('Cancellation requires explicitly shared canonical registries.');
            }
            $instance = $container->make($class);
            if (! $instance instanceof $class || $container->make($class) !== $instance) {
                throw new LogicException('Cancellation requires correctly typed shared canonical registries.');
            }
            $registries[$class] = $instance;
        }
        foreach ([McpCancellationAuthority::class, McpCancellationOrigins::class, CancellationAdapter::class,
            CancellationPolicy::class, CancellationPreviewContract::class, CancellationTool::class] as $class) {
            if ($container->bound($class)) {
                throw new LogicException('Cancellation cannot replace an existing owned binding.');
            }
        }
        $id = CancellationSchemas::OPERATION;
        $schema = $registries[OperationSchemaRegistry::class]->get($id);
        $expected = new OperationSchema($id, 1, CancellationSchemas::input(), [
            'saved' => CancellationSchemas::result(), 'unchanged' => CancellationSchemas::result(),
        ], ['pending_approval', 'queued', 'unstarted_items', 'supported_running_cancel']);
        if ($registries[OperationRegistry::class]->get($id) != OperationRegistry::application()->get($id)
            || $schema->operationId !== $id || $schema->version !== 1 || $schema->requiresFields
            || $schema->variants !== $expected->variants
            || json_encode($schema->inputJsonSchema(), JsonValue::FLAGS) !== json_encode($expected->inputJsonSchema(), JsonValue::FLAGS)
            || json_encode($schema->outputJsonSchema(), JsonValue::FLAGS) !== json_encode($expected->outputJsonSchema(), JsonValue::FLAGS)) {
            throw new LogicException('Cancellation requires the exact reviewed operation and closed schema.');
        }
        $origins = $container->make(McpCancellationOrigins::class);
        $authority = $container->make(McpCancellationAuthority::class, ['origins' => $origins]);
        $adapter = new CancellationAdapter($authority);
        $policy = new CancellationPolicy($authority);
        $preview = new CancellationPreviewContract();
        $adapters = $registries[OperationAdapters::class];
        $policies = $registries[McpOperationPolicies::class];
        $previews = $registries[ApprovalPreviewContracts::class];
        $tool = new CancellationTool($adapter, $policy, $preview, $adapters, $policies, $previews, $registries[OperationSchemaRegistry::class]);
        foreach ($registries as $class => $instance) {
            if ($container->make($class) !== $instance) {
                throw new LogicException('Cancellation registry identities cannot change during construction.');
            }
        }
        (clone $adapters)->register($adapter);
        (clone $policies)->register($id, $policy);
        (clone $previews)->register($preview);
        $adapters->register($adapter);
        $policies->register($id, $policy);
        $previews->register($preview);
        foreach ([$origins, $authority, $adapter, $policy, $preview, $tool] as $instance) {
            $container->instance($instance::class, $instance);
        }

        return $tool;
    }
}
