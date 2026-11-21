<?php

namespace App\Service\Mcp\Lifecycle;

use App\Service\Forms\FormLifecycleOperations;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\NativeFormInitialization;
use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Operations\OperationLimits;
use App\Service\Mcp\Operations\OperationPayloads;
use App\Service\Mcp\Projections\Lifecycle\CreateResult;
use App\Service\Mcp\Projections\Lifecycle\TrashResult;
use App\Service\Mcp\Projections\Lifecycle\UnpublishResult;
use App\Service\Mcp\Runtime\McpOperationTool;
use App\Service\Mcp\Schemas\FormsLifecycle\TrashPreviewContract;
use App\Service\Mcp\Schemas\FormsLifecycle\TrashSchemas;
use App\Service\Mcp\Schemas\FormsLifecycle\UnpublishPreviewContract;
use App\Service\Mcp\Schemas\FormsLifecycle\UnpublishSchemas;
use App\Service\Mcp\Schemas\FormsLifecycle\CreatePreviewContract;
use App\Service\Mcp\Schemas\FormsLifecycle\CreateSchemas;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\OperationSchema;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use App\Service\Plans\NativeEntitlementRoots;
use Illuminate\Contracts\Container\Container;
use LogicException;

final class FormLifecycleModule
{
    /** @return list<McpOperationTool> */
    public function register(Container $container): array
    {
        $required = [
            OperationRegistry::class,
            OperationSchemaRegistry::class,
            OperationAdapters::class,
            McpOperationPolicies::class,
            ApprovalPreviewContracts::class,
        ];
        foreach ($required as $class) {
            if (! $container->bound($class)) {
                throw new LogicException('The canonical MCP registries must be bound before the form lifecycle module.');
            }
        }
        foreach ([
            FormTrashAdapter::class, FormTrashPolicy::class, TrashPreviewContract::class, FormTrashTool::class,
            FormUnpublishAdapter::class, FormUnpublishPolicy::class, UnpublishPreviewContract::class, FormUnpublishTool::class,
            FormCreateAdapter::class, FormCreatePolicy::class, CreatePreviewContract::class, FormCreateTool::class,
            NativeFormInitialization::class, FormCreationClaims::class, FormCreationDiscovery::class,
        ] as $class) {
            if ($container->bound($class)) {
                throw new LogicException('The form lifecycle module cannot replace an existing binding.');
            }
        }
        $registries = [];
        foreach ($required as $class) {
            $instance = $container->make($class);
            if (! $instance instanceof $class || $container->make($class) !== $instance) {
                throw new LogicException('The form lifecycle module requires shared canonical registry instances.');
            }
            $registries[$class] = $instance;
        }
        $operations = $registries[OperationRegistry::class];
        $schemas = $registries[OperationSchemaRegistry::class];
        $adapters = $registries[OperationAdapters::class];
        $policies = $registries[McpOperationPolicies::class];
        $previews = $registries[ApprovalPreviewContracts::class];
        $access = new FormLifecycleAccess();
        $native = $container->make(FormLifecycleOperations::class);
        $readiness = new FormLifecycleReadiness($container, $operations, $schemas, $adapters, $policies, $previews);
        $trashPreview = new TrashPreviewContract();
        $unpublishPreview = new UnpublishPreviewContract();
        $trash = new FormTrashTool(
            new FormTrashAdapter($access, $native, $previews, new TrashResult()),
            $access,
            $trashPreview,
            $readiness,
        );
        $unpublish = new FormUnpublishTool(
            new FormUnpublishAdapter($access, $native, $previews, new UnpublishResult()),
            $access,
            $unpublishPreview,
            $readiness,
        );
        $payloads = $container->make(OperationPayloads::class);
        $limits = $container->make(OperationLimits::class);
        $definitions = $container->make(FormDefinitionOperations::class);
        $claims = new FormCreationClaims($payloads, $limits);
        $discovery = new FormCreationDiscovery(
            $claims,
            $container->make(McpCredentialValidator::class),
            $payloads,
            $limits,
        );
        $initializer = new NativeFormInitialization($container->make(NativeEntitlementRoots::class), $definitions);
        $creationAccess = new FormCreateAccess($access);
        $creationPreview = new CreatePreviewContract();
        $creation = new FormCreateTool(
            new FormCreateAdapter(
                $creationAccess,
                $discovery,
                $claims,
                $definitions,
                $initializer,
                $previews,
                new CreateResult(),
            ),
            $creationAccess,
            $discovery,
            $creationPreview,
            $readiness,
        );
        $candidates = [
            [$trash, $trashPreview, new OperationSchema(
                TrashSchemas::OPERATION,
                1,
                TrashSchemas::input(),
                ['saved' => TrashSchemas::result(), 'unchanged' => TrashSchemas::result()],
                TrashSchemas::variants(),
            )],
            [$unpublish, $unpublishPreview, new OperationSchema(
                UnpublishSchemas::OPERATION,
                1,
                UnpublishSchemas::input(),
                ['saved' => UnpublishSchemas::result(), 'unchanged' => UnpublishSchemas::result()],
                UnpublishSchemas::variants(),
            )],
            [$creation, $creationPreview, new OperationSchema(
                CreateSchemas::OPERATION,
                1,
                CreateSchemas::input(),
                ['saved' => CreateSchemas::result(), 'unchanged' => CreateSchemas::result()],
                CreateSchemas::variants(),
            )],
        ];
        $canonical = OperationRegistry::application();
        $stagedAdapters = clone $adapters;
        $stagedPolicies = clone $policies;
        $stagedPreviews = clone $previews;
        foreach ($candidates as [$tool, $preview, $expected]) {
            $id = $tool->adapter()->operationId();
            $schema = $schemas->get($id);
            if ($operations->get($id) != $canonical->get($id)
                || $schema->operationId !== $expected->operationId
                || $schema->version !== $expected->version
                || $schema->variants !== $expected->variants
                || $schema->requiresFields !== $expected->requiresFields
                || json_encode($schema->inputJsonSchema(), JsonValue::FLAGS) !== json_encode($expected->inputJsonSchema(), JsonValue::FLAGS)
                || json_encode($schema->outputJsonSchema(), JsonValue::FLAGS) !== json_encode($expected->outputJsonSchema(), JsonValue::FLAGS)) {
                throw new LogicException('The form lifecycle module requires its exact canonical operation and schema profiles.');
            }
            $stagedAdapters->register($tool->adapter());
            $stagedPolicies->register($id, $tool->policy());
            $stagedPreviews->register($preview);
        }

        foreach ($candidates as [$tool, $preview]) {
            $adapters->register($tool->adapter());
            $policies->register($tool->adapter()->operationId(), $tool->policy());
            $previews->register($preview);
        }
        foreach ($candidates as [$tool, $preview]) {
            foreach ([$tool, $tool->adapter(), $tool->policy(), $preview] as $instance) {
                $container->instance($instance::class, $instance);
            }
        }
        foreach ([$initializer, $claims, $discovery] as $instance) {
            $container->instance($instance::class, $instance);
        }

        return [$trash, $unpublish, $creation];
    }
}
