<?php

namespace App\Service\Mcp\Exports;

use App\Models\Mcp\McpOperation;
use App\Models\Mcp\McpOutboxEffect;
use App\Service\Mcp\Artifacts\ArtifactFailure;
use App\Service\Mcp\Artifacts\ArtifactMaintenance;
use App\Service\Mcp\Artifacts\ArtifactRecords;
use App\Service\Mcp\Artifacts\ArtifactWriteUncertain;
use App\Service\Mcp\Artifacts\EncryptedArtifactStore;
use App\Service\Mcp\Auth\McpExecutionContext;
use App\Service\Mcp\Auth\McpExecutionGrants;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Operations\DurableOperationAdapter;
use App\Service\Mcp\Operations\EffectExecutor;
use App\Service\Mcp\Operations\EffectInvocation;
use App\Service\Mcp\Operations\EffectOutcome;
use App\Service\Mcp\Operations\EffectState;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Runtime\McpRuntimeFailure;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\Exports\ExportSchemas;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\SchemaValidator;
use Illuminate\Support\Facades\DB;
use League\Flysystem\FilesystemException;

final readonly class SubmissionExportExecutor implements EffectExecutor
{
    public function __construct(
        private McpExecutionGrants $grants,
        private ArtifactRecords $records,
        private ExportScope $scope,
        private ExportRenderer $renderer,
        private EncryptedArtifactStore $store,
        private ArtifactMaintenance $maintenance,
        private ExportReadiness $readiness,
    ) {
    }

    public function execute(EffectInvocation $invocation): EffectOutcome
    {
        if (DB::transactionLevel() !== 0) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $this->readiness->assert();
        $work = $this->inspect($invocation);
        try {
            $file = $this->renderer->render($work->snapshot, ExportFormat::from($work->plan->value()->arguments->format));
            $work->plan->assertFile($file);
        } catch (ContractViolation|OperationException) {
            $this->maintenance->invalidate($work->artifactId, ArtifactFailure::StorageFailure);

            return new EffectOutcome(EffectState::Failed, (object) [], OperationFailure::PayloadUnavailable);
        }
        try {
            $this->store->put($work->artifactId, $file);
        } catch (ArtifactWriteUncertain) {
            try {
                $this->store->read($work->artifactId, $file->bytes, $file->digest);
            } catch (FilesystemException|OperationException) {
                $this->maintenance->invalidate($work->artifactId, ArtifactFailure::StorageFailure);

                return new EffectOutcome(EffectState::Uncertain, (object) [], OperationFailure::ProviderUncertain);
            }
        } catch (OperationException $failure) {
            $this->maintenance->invalidate($work->artifactId, ArtifactFailure::StorageFailure);
            throw $failure;
        }
        try {
            $this->publish($invocation, $work, $file);
        } catch (OperationException|McpOAuthException|ContractViolation|McpRuntimeFailure $failure) {
            $reason = $failure instanceof OperationException ? match ($failure->failure) {
                OperationFailure::Expired, OperationFailure::ResultExpired => ArtifactFailure::Expired,
                OperationFailure::StaleProposal => ArtifactFailure::SourceChanged,
                OperationFailure::Revoked, OperationFailure::Forbidden => ArtifactFailure::Revoked,
                default => ArtifactFailure::OriginUnavailable,
            } : ($failure instanceof McpOAuthException ? ArtifactFailure::Revoked : ArtifactFailure::OriginUnavailable);
            $this->maintenance->invalidate($work->artifactId, $reason);
            throw $failure;
        }

        return new EffectOutcome(EffectState::Succeeded, (object) ['artifact_id' => $work->artifactId, 'bytes' => $file->bytes]);
    }

    private function inspect(EffectInvocation $invocation): ExportEffectWork
    {
        $effect = McpOutboxEffect::query()->find($invocation->effectId) ?? throw new OperationException(OperationFailure::NotFound);
        $operation = McpOperation::query()->find($effect->operation_id) ?? throw new OperationException(OperationFailure::NotFound);

        return $this->grants->withLocked($operation, function (McpExecutionContext $context, McpOperation $current, SemanticProposal $proposal, DurableOperationAdapter $adapter) use ($invocation): ExportEffectWork {
            if (! $adapter instanceof SubmissionExportAdapter) {
                throw new OperationException(OperationFailure::NotConfigured);
            }
            $plan = ExportPlan::fromProposal($proposal);
            $this->assertInvocation($invocation, $plan);
            $snapshot = $this->scope->restore($context, $plan);
            $effect = $this->effect($invocation, $current->id);
            $artifact = $this->records->bound($current, $plan, lock: true);
            $this->records->attach($artifact, $effect);

            return new ExportEffectWork($current->id, $artifact->id, $effect->fence, $plan, $snapshot);
        });
    }

    private function publish(EffectInvocation $invocation, ExportEffectWork $work, RenderedExport $file): void
    {
        $operation = McpOperation::query()->find($work->operationId) ?? throw new OperationException(OperationFailure::NotFound);
        $this->grants->withLocked($operation, function (McpExecutionContext $context, McpOperation $current, SemanticProposal $proposal, DurableOperationAdapter $adapter) use ($invocation, $work, $file): void {
            if (! $adapter instanceof SubmissionExportAdapter) {
                throw new OperationException(OperationFailure::NotConfigured);
            }
            $plan = ExportPlan::fromProposal($proposal);
            $this->assertInvocation($invocation, $plan);
            $this->scope->restore($context, $plan);
            $effect = $this->effect($invocation, $current->id);
            if ($effect->fence !== $work->fence) {
                throw new OperationException(OperationFailure::LeaseLost);
            }
            $artifact = $this->records->bound($current, $plan, $work->artifactId, lock: true);
            $this->records->attach($artifact, $effect);
            $plan->assertFile($file);
            $this->records->publish($artifact, $file);
        });
    }

    private function effect(EffectInvocation $invocation, string $operationId): McpOutboxEffect
    {
        $effect = McpOutboxEffect::query()->whereKey($invocation->effectId)->where('operation_id', $operationId)->lockForUpdate()->first()
            ?? throw new OperationException(OperationFailure::NotFound);
        if (! hash_equals($effect->effect_key, $invocation->effectKey) || $effect->executor !== ExportPlan::EXECUTOR
            || $effect->position !== 1 || $effect->state !== EffectState::Sending
            || $effect->lease_until === null || $effect->lease_until->lte(now())) {
            throw new OperationException(OperationFailure::LeaseLost);
        }

        return $effect;
    }

    private function assertInvocation(EffectInvocation $invocation, ExportPlan $plan): void
    {
        $validator = new SchemaValidator();
        $destination = $validator->validate(ExportSchemas::destination(), $invocation->destination, ErrorCode::InvalidOutput);
        $payload = $validator->validate(ExportSchemas::effect(), $invocation->payload, ErrorCode::InvalidOutput);
        $intent = $plan->proposal()->effects[0];
        if (JsonValue::canonical($destination) !== JsonValue::canonical($intent->destination)
            || JsonValue::canonical($payload) !== JsonValue::canonical($intent->payload)) {
            throw new OperationException(OperationFailure::PayloadUnavailable);
        }
    }
}
