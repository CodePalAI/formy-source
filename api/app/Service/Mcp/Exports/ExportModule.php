<?php

namespace App\Service\Mcp\Exports;

use App\Service\Forms\Submissions\ScopedSubmissionReader;
use App\Service\Forms\Submissions\SubmissionReadBudget;
use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Artifacts\ArtifactMaintenance;
use App\Service\Mcp\Artifacts\ArtifactReadAdapter;
use App\Service\Mcp\Artifacts\ArtifactRecords;
use App\Service\Mcp\Artifacts\EncryptedArtifactStore;
use App\Service\Mcp\Artifacts\McpArtifactAccess;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpExecutionGrantValidator;
use App\Service\Mcp\Auth\McpExecutionAuthorizationLocks;
use App\Service\Mcp\Auth\McpExecutionGrants;
use App\Service\Mcp\Auth\McpGrantAuthorizer;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Operations\EffectExecutors;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Operations\OperationLimits;
use App\Service\Mcp\Operations\OperationMaintenance;
use App\Service\Mcp\Operations\OperationPayloads;
use App\Service\Mcp\Operations\StoredOperation;
use App\Service\Mcp\Projections\MetadataProjector;
use App\Service\Mcp\Projections\SubmissionProjector;
use App\Service\Mcp\Runtime\McpReadAccess;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use App\Service\Mcp\Schemas\SafeContractValidator;
use App\Service\Mcp\Submissions\SubmissionReadFields;
use Illuminate\Contracts\Container\Container;
use Illuminate\Database\DatabaseManager;
use LogicException;

final class ExportModule
{
    private const REGISTRIES = [
        OperationRegistry::class, OperationSchemaRegistry::class, OperationAdapters::class,
        McpOperationPolicies::class, ApprovalPreviewContracts::class, EffectExecutors::class,
    ];

    private const BINDINGS = [
        ExportSources::class, ArtifactRecords::class, ArtifactMaintenance::class,
        McpArtifactAccess::class, ExportReadiness::class, ExportComponents::class,
    ];

    public function register(Container $container, EncryptedArtifactStore $store, ExportLimits $limits): ExportComponents
    {
        foreach (self::REGISTRIES as $class) {
            if (! $container->bound($class)) {
                throw new LogicException('Canonical MCP registries must be bound before the export module.');
            }
        }
        self::assertUnbound($container);
        $registries = [];
        foreach (self::REGISTRIES as $class) {
            $registries[$class] = self::canonical($container, $class);
        }
        $built = self::build($container, $store, $limits);
        $components = $built['components'];
        $operations = $registries[OperationRegistry::class];
        $schemas = $registries[OperationSchemaRegistry::class];
        $canonicalOperations = OperationRegistry::application();
        $canonicalSchemas = OperationSchemaRegistry::application();
        foreach (['submissions.export', 'artifacts.redeem'] as $id) {
            $schema = $schemas->get($id);
            $expected = $canonicalSchemas->get($id);
            if ($operations->get($id)->version !== 1 || $operations->get($id) != $canonicalOperations->get($id)
                || $schema->operationId !== $id || $schema->version !== 1
                || $schema->variants !== $expected->variants || $schema->requiresFields !== $expected->requiresFields
                || json_encode($schema->inputJsonSchema(), JsonValue::FLAGS) !== json_encode($expected->inputJsonSchema(), JsonValue::FLAGS)
                || json_encode($schema->outputJsonSchema(), JsonValue::FLAGS) !== json_encode($expected->outputJsonSchema(), JsonValue::FLAGS)) {
                throw new LogicException('The export module requires its exact canonical v1 operation and schema profiles.');
            }
        }
        if (($schemas->get('submissions.export')->input->properties['format']->constraints['enum'] ?? null) !== ['csv', 'json', 'xlsx']
            || ($schemas->get('submissions.export')->input->properties['status']->constraints['enum'] ?? null) !== ['completed']
            || $components->adapter->version() !== 1) {
            throw new LogicException('The export module requires the qualified completed-response CSV/JSON/XLSX profile.');
        }
        foreach ($registries as $class => $registry) {
            if (self::canonical($container, $class) !== $registry) {
                throw new LogicException('Canonical export dependencies cannot change during construction.');
            }
        }
        $adapters = $registries[OperationAdapters::class];
        $policies = $registries[McpOperationPolicies::class];
        $previews = $registries[ApprovalPreviewContracts::class];
        $executors = $registries[EffectExecutors::class];
        self::install($components, clone $adapters, clone $policies, clone $previews, clone $executors);
        self::assertUnbound($container);

        self::install($components, $adapters, $policies, $previews, $executors);
        self::commit($container, $built['bindings']);

        return $components;
    }

    /** Builds owned services only. Parent explicitly registers domain/tool/preview bindings and boot-time privacy hooks. */
    public static function components(Container $container, EncryptedArtifactStore $store, ExportLimits $limits = new ExportLimits()): ExportComponents
    {
        $built = self::build($container, $store, $limits);
        self::commit($container, $built['bindings']);

        return $built['components'];
    }

    /** @return array{components: ExportComponents, bindings: list<object>} */
    private static function build(Container $container, EncryptedArtifactStore $store, ExportLimits $limits): array
    {
        if ($container->bound(ExportComponents::class) || $store->limits() != $limits) {
            throw new LogicException('The export module must be composed once with an explicit private store.');
        }
        foreach ([OperationRegistry::class, OperationSchemaRegistry::class, OperationAdapters::class] as $required) {
            if (! $container->bound($required)) {
                throw new LogicException('Canonical MCP registry and durable core bindings are required.');
            }
        }
        $schemas = $container->make(OperationSchemaRegistry::class);
        $contracts = new SafeContractValidator($schemas);
        $metadata = new MetadataProjector($schemas);
        $access = new McpReadAccess($container->make(OperationRegistry::class));
        $reader = new ScopedSubmissionReader(
            $container->make(DatabaseManager::class),
            $contracts,
            new SubmissionProjector($schemas),
            new SubmissionReadBudget(),
        );
        $renderer = new ExportRenderer($limits);
        $scope = new ExportScope($reader, new SubmissionReadFields($contracts), $access, $contracts, $metadata, $renderer, $limits);
        $readiness = new ExportReadiness($container, $reader, $store);
        $sources = new ExportSources($container->make(StoredOperation::class), $container->make(OperationAdapters::class));
        $records = new ArtifactRecords($sources, $container->make(OperationPayloads::class), $container->make(OperationLimits::class));
        $maintenance = new ArtifactMaintenance(
            $container->make(OperationMaintenance::class),
            $store,
            $container->make(McpCredentialValidator::class),
            $container->make(StoredOperation::class),
        );
        $artifactAccess = new McpArtifactAccess(
            $container->make(McpCredentialValidator::class),
            $container->make(McpGrantAuthorizer::class),
            $container->make(McpExecutionGrantValidator::class),
            $container->make(StoredOperation::class),
            $records,
            $scope,
            $readiness,
            $store,
            $metadata,
            new ExportResultPresenter(),
            $access,
            $container->make(OperationAdapters::class),
            $container->make(OperationPayloads::class),
            $container->make(OperationLimits::class),
            $container->make(McpExecutionAuthorizationLocks::class),
        );
        $adapter = new SubmissionExportAdapter($contracts, $scope, new ExportQuota($limits), $readiness, $records, $artifactAccess);
        $policy = new SubmissionExportPolicy($scope);
        $executor = new SubmissionExportExecutor(
            $container->make(McpExecutionGrants::class),
            $records,
            $scope,
            $renderer,
            $store,
            $maintenance,
            $readiness,
        );
        $discovery = new ExportDiscovery($access, $container->make(OperationRegistry::class));
        $components = new ExportComponents(
            $adapter,
            $policy,
            $executor,
            new ExportApprovalPreviewContract(),
            new SubmissionExportTool($adapter, $policy, $readiness, $discovery),
            new ArtifactReadAdapter($artifactAccess, $readiness, $discovery),
        );
        return [
            'components' => $components,
            'bindings' => [$sources, $records, $maintenance, $artifactAccess, $readiness, $components],
        ];
    }

    /**
     * @template T of object
     * @param class-string<T> $class
     * @return T
     */
    private static function canonical(Container $container, string $class): object
    {
        if (! $container->bound($class)) {
            throw new LogicException('Canonical MCP registries must remain explicitly bound.');
        }
        $registry = $container->make($class);
        if (! $registry instanceof $class || $container->make($class) !== $registry) {
            throw new LogicException('The export module requires shared canonical registry instances.');
        }

        return $registry;
    }

    private static function assertUnbound(Container $container): void
    {
        foreach (self::BINDINGS as $class) {
            if ($container->bound($class)) {
                throw new LogicException('The export module cannot replace an existing owned service binding.');
            }
        }
    }

    private static function install(
        ExportComponents $components,
        OperationAdapters $adapters,
        McpOperationPolicies $policies,
        ApprovalPreviewContracts $previews,
        EffectExecutors $executors,
    ): void {
        $adapters->register($components->adapter);
        $policies->register($components->adapter->operationId(), $components->policy);
        $previews->register($components->preview);
        $executors->register(ExportPlan::EXECUTOR, $components->executor);
    }

    /** @param list<object> $bindings */
    private static function commit(Container $container, array $bindings): void
    {
        foreach ($bindings as $service) {
            $container->instance($service::class, $service);
        }
    }
}
