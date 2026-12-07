<?php

namespace App\Service\Mcp\Exports;

use App\Service\Database\SchemaPresence;
use App\Service\Forms\Submissions\ScopedSubmissionReader;
use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Artifacts\EncryptedArtifactStore;
use App\Service\Mcp\Artifacts\ExportLifecycleRegistration;
use App\Service\Mcp\Auth\McpExecutionGrantValidator;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Auth\McpSourceReadExportPolicy;
use App\Service\Mcp\Operations\EffectExecutors;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use Illuminate\Contracts\Container\Container;

final readonly class ExportReadiness
{
    public function __construct(private Container $container, private ScopedSubmissionReader $reader, private EncryptedArtifactStore $store)
    {
    }

    public function ready(): bool
    {
        $schema = $this->container->make(SchemaPresence::class);
        if (! $this->store->qualified() || ! $this->container->bound(ExportComponents::class)
            || ! ExportLifecycleRegistration::installed($this->container)
            || ! method_exists(McpExecutionGrantValidator::class, 'assertResultAuthority')
            || ! method_exists(ApprovalPreviewContracts::class, 'forOperation')
            || ! interface_exists(McpSourceReadExportPolicy::class)
            || ! $this->reader->available() || ! $schema->hasTable('mcp_artifacts')
            || ! $schema->hasTable('mcp_export_sources') || ! $schema->hasTable('mcp_execution_grants')) {
            return false;
        }
        $components = $this->container->make(ExportComponents::class);
        $policies = $this->container->make(McpOperationPolicies::class);
        if (! $policies->has('submissions.export') || ! $policies->forOperation('submissions.export') instanceof McpSourceReadExportPolicy
            || $policies->forOperation('submissions.export') !== $components->policy
            || ! $policies->has('operations.result') || ! $policies->has('operations.status')) {
            return false;
        }
        try {
            return $this->container->make(OperationAdapters::class)->get('submissions.export', 1) === $components->adapter
                && $this->container->make(EffectExecutors::class)->get(ExportPlan::EXECUTOR) === $components->executor
                && $this->container->make(ApprovalPreviewContracts::class)->forOperation('submissions.export', 1) === $components->preview;
        } catch (OperationException $failure) {
            if ($failure->failure !== OperationFailure::NotConfigured) {
                throw $failure;
            }

            return false;
        }
    }

    public function assert(): void
    {
        if (! $this->ready()) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
    }

    public function producerReady(): bool
    {
        return $this->ready() && XlsxExportCodec::available();
    }

    public function assertProducerReady(): void
    {
        if (! $this->producerReady()) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
    }
}
