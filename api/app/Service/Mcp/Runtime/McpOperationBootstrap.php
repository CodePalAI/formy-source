<?php

namespace App\Service\Mcp\Runtime;

use App\Mcp\Tools\OperationRecordTool;
use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Artifacts\EncryptedArtifactStore;
use App\Service\Mcp\Authoring\DraftAuthoringModule;
use App\Service\Mcp\Auth\McpOAuthConfig;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Cancellation\CancellationModule;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Exports\ExportLimits;
use App\Service\Mcp\Exports\ExportModule;
use App\Service\Mcp\Lifecycle\FormLifecycleModule;
use App\Service\Mcp\Operations\EffectExecutors;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Operations\OperationRecordPolicy;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use Illuminate\Contracts\Container\Container;
use Illuminate\Support\Facades\DB;
use LogicException;

final readonly class McpOperationBootstrap
{
    public function __construct(private Container $container, private McpOperationConfiguration $configuration)
    {
    }

    public function register(): ?McpOperationInstallation
    {
        $modules = $this->configuration->modules();
        $this->configuration->admissionsEnabled();
        if ($this->container->bound(McpOperationInstallation::class)) {
            $installed = $this->container->make(McpOperationInstallation::class);
            $installed->assertCurrent($this->container);

            return $installed;
        }
        if ($modules === []) {
            return null;
        }
        if (DB::transactionLevel() !== 0) {
            throw new LogicException('MCP operation modules must be installed before entering database authority scopes.');
        }
        foreach ([McpOperationToolRegistry::class, McpApprovalContinuation::class] as $owned) {
            if ($this->container->bound($owned)) {
                throw new LogicException('MCP operation runtime bindings are already installed.');
            }
        }
        $canonical = [];
        foreach ([
            OperationRegistry::class, OperationSchemaRegistry::class, OperationAdapters::class,
            McpOperationPolicies::class, ApprovalPreviewContracts::class, EffectExecutors::class,
        ] as $class) {
            if (! $this->container->bound($class)) {
                throw new LogicException('MCP operation modules require explicit canonical application registries.');
            }
            $instance = $this->container->make($class);
            if (! $instance instanceof $class || $this->container->make($class) !== $instance) {
                throw new LogicException('MCP operation registries must be shared canonical objects.');
            }
            $canonical[$class] = $instance;
        }
        $continuation = $this->configuration->continuation($this->container->make(McpOAuthConfig::class));
        $limits = $this->container->make(McpRuntimeLimits::class);
        $recordPolicy = $this->container->make(OperationRecordPolicy::class);
        $policies = $this->container->make(McpOperationPolicies::class);
        $preflight = clone $policies;
        foreach (['operations.status', 'operations.result'] as $id) {
            $preflight->register($id, $recordPolicy);
        }
        $exportStore = in_array('submission_exports', $modules, true)
            ? $this->container->make(EncryptedArtifactStore::class) : null;
        $signature = $this->configuration->signature();
        $tools = $reads = [];
        foreach ($modules as $module) {
            if ($module === 'cancellation') {
                continue;
            }
            if ($module === 'submission_exports') {
                $exports = (new ExportModule())->register(
                    $this->container,
                    $exportStore,
                    $this->container->make(ExportLimits::class),
                );
                $tools[] = $exports->tool;
                $reads[] = $exports->metadata;
            } else {
                array_push($tools, ...match ($module) {
                    'draft_authoring' => (new DraftAuthoringModule())->register($this->container),
                    'form_lifecycle' => (new FormLifecycleModule())->register($this->container),
                });
            }
        }
        if (in_array('cancellation', $modules, true)) {
            $tools[] = (new CancellationModule())->register($this->container);
        }
        $registry = new McpOperationToolRegistry(
            $this->container->make(OperationRegistry::class),
            $this->container->make(OperationSchemaRegistry::class),
            $this->container->make(OperationAdapters::class),
            $policies,
            $this->container->make(ApprovalPreviewContracts::class),
            $continuation,
            $tools,
        );
        $records = [];
        foreach (['operations.status', 'operations.result'] as $id) {
            $contract = new McpOperationRecordContract(
                $this->container->make(OperationRegistry::class)->get($id),
                $this->container->make(OperationSchemaRegistry::class)->get($id),
                $registry,
            );
            (new OperationRecordTool($contract, $limits))->toArray();
            $records[$contract->operation->plannedTool] = $contract;
        }
        foreach ($canonical as $class => $instance) {
            if (! $this->container->bound($class) || $this->container->make($class) !== $instance) {
                throw new LogicException('MCP operation assembly changed a canonical registry.');
            }
        }
        foreach (['operations.status', 'operations.result'] as $id) {
            $policies->register($id, $recordPolicy);
        }
        $this->container->instance(McpApprovalContinuation::class, $continuation);
        $this->container->instance(McpOperationToolRegistry::class, $registry);
        $canonical[McpApprovalContinuation::class] = $continuation;
        $canonical[McpOperationToolRegistry::class] = $registry;
        $installed = new McpOperationInstallation($registry, $reads, $records, $canonical, $this->configuration, $signature);
        $installed->assertCurrent($this->container);
        $this->container->instance(McpOperationInstallation::class, $installed);

        return $installed;
    }
}
