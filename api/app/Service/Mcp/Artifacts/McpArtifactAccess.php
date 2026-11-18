<?php

namespace App\Service\Mcp\Artifacts;

use App\Models\Mcp\McpArtifact;
use App\Models\Mcp\McpOperation;
use App\Models\Mcp\McpOutboxEffect;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpExecutionGrantValidator;
use App\Service\Mcp\Auth\McpExecutionAuthorizationLocks;
use App\Service\Mcp\Auth\McpGrantAuthorizer;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Exports\ExportPlan;
use App\Service\Mcp\Exports\ExportReadiness;
use App\Service\Mcp\Exports\ExportResultPresenter;
use App\Service\Mcp\Exports\ExportScope;
use App\Service\Mcp\Exports\ExportSnapshot;
use App\Service\Mcp\Exports\RenderedExport;
use App\Service\Mcp\Exports\SubmissionExportAdapter;
use App\Service\Mcp\Operations\EffectState;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLimits;
use App\Service\Mcp\Operations\OperationPayloads;
use App\Service\Mcp\Operations\StoredOperation;
use App\Service\Mcp\Projections\MetadataProjector;
use App\Service\Mcp\Runtime\McpReadAccess;
use App\Service\Mcp\Runtime\McpReadOperation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\Exports\ExportSchemas;
use App\Service\Mcp\Schemas\Scalars;
use App\Service\Mcp\Schemas\SchemaValidator;
use Illuminate\Support\Facades\DB;
use stdClass;

final readonly class McpArtifactAccess
{
    public function __construct(
        private McpCredentialValidator $credentials,
        private McpGrantAuthorizer $grants,
        private McpExecutionGrantValidator $authority,
        private StoredOperation $stored,
        private ArtifactRecords $records,
        private ExportScope $scope,
        private ExportReadiness $readiness,
        private EncryptedArtifactStore $store,
        private MetadataProjector $metadata,
        private ExportResultPresenter $presenter,
        private McpReadAccess $access,
        private OperationAdapters $adapters,
        private OperationPayloads $payloads,
        private OperationLimits $limits,
        private McpExecutionAuthorizationLocks $authorizationLocks,
    ) {
    }

    public function authorize(McpCredentialContext $context, string $artifactId): McpOperationAuthorization
    {
        return $this->credentials->withLocked($context, function (McpCredentialContext $fresh) use ($artifactId): McpOperationAuthorization {
            [, , , $authorization] = $this->authorized($fresh, $artifactId, true);

            return new McpOperationAuthorization($authorization->targets, usesSensitiveData: true);
        });
    }

    public function metadata(McpCredentialContext $context, string $artifactId): stdClass
    {
        return $this->credentials->withLocked($context, function (McpCredentialContext $fresh) use ($artifactId): stdClass {
            [$artifact] = $this->authorized($fresh, $artifactId, true);

            return $this->project($artifact);
        });
    }

    public function result(McpCredentialContext $context, stdClass $committed): stdClass
    {
        $committed = (new SchemaValidator())->validate(ExportSchemas::committed(), $committed, ErrorCode::InvalidOutput);

        return $this->credentials->withLocked($context, function (McpCredentialContext $fresh) use ($committed): stdClass {
            [$artifact, , $snapshot] = $this->authorized($fresh, $committed->artifact_id, false);
            if ($artifact->operation_id !== $committed->operation_id) {
                throw new OperationException(OperationFailure::PayloadUnavailable);
            }
            if (in_array($artifact->state, [ArtifactState::Purging, ArtifactState::Purged], true)) {
                return $this->presenter->present($snapshot, $artifact->format, failure: $artifact->failure_code ?? ArtifactFailure::OriginUnavailable);
            }
            if (! $this->available($artifact)) {
                return $this->presenter->present($snapshot, $artifact->format);
            }

            return $this->presenter->present($snapshot, $artifact->format, $this->project($artifact));
        });
    }

    public function download(McpCredentialContext $context, string $artifactId): ArtifactDownload
    {
        if (DB::transactionLevel() !== 0) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $before = $this->credentials->withLocked($context, function (McpCredentialContext $fresh) use ($artifactId): array {
            [$artifact, $plan] = $this->authorized($fresh, $artifactId, true);

            return [$artifact, $plan, $fresh->authorityFingerprint()];
        });
        [$artifact, $plan, $fingerprint] = $before;
        $body = $this->store->read($artifact->id, $artifact->bytes, $artifact->content_hash);
        $file = new RenderedExport($artifact->format, $body, $plan->limits);
        $plan->assertFile($file);
        $this->credentials->withLocked($context, function (McpCredentialContext $fresh) use ($artifact, $fingerprint, $file): void {
            [$current, $plan] = $this->authorized($fresh, $artifact->id, true);
            if ($current->operation_id !== $artifact->operation_id || $current->bytes !== $artifact->bytes
                || ! hash_equals($current->content_hash, $artifact->content_hash)
                || ! hash_equals($fingerprint, $fresh->authorityFingerprint())) {
                throw new OperationException(OperationFailure::Revoked);
            }
            $plan->assertFile($file);
        });

        return new ArtifactDownload($artifact->id, $file);
    }

    /** @return array{McpArtifact,ExportPlan,ExportSnapshot,McpOperationAuthorization} */
    private function authorized(McpCredentialContext $fresh, string $artifactId, bool $requireAvailable): array
    {
        $this->readiness->assert();
        (new SchemaValidator())->validate(Scalars::uuid(), $artifactId);
        $artifact = McpArtifact::query()->whereKey($artifactId)->where('connection_id', $fresh->identifiers()['connection_id'])->first()
            ?? throw new OperationException(OperationFailure::NotFound);
        $operation = McpOperation::query()->find($artifact->operation_id) ?? throw new OperationException(OperationFailure::NotFound);
        $this->stored->assertOwner($fresh, $operation);
        $arguments = $this->stored->arguments($operation);
        $plan = ExportPlan::fromProposal($this->stored->proposal($operation));
        $this->scope->lock($fresh, $arguments, $plan->proposal());
        $this->authorizationLocks->acquire($fresh, 'submissions.export', get_object_vars($arguments));
        $this->grants->authorize($fresh, 'operations.result', ['operation_id' => $operation->id]);
        $authorization = $this->grants->authorize($fresh, 'submissions.export', get_object_vars($arguments));
        foreach ($authorization->targets as $target) {
            $this->access->assertPermits(McpReadOperation::Artifact, $fresh, $target->workspaceId, $target->formId, $target->fieldIds);
        }
        $this->authority->assertResultAuthority($fresh, $operation);
        $adapter = $this->adapters->get($operation->operation_type, $operation->operation_version);
        if (! $adapter instanceof SubmissionExportAdapter) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        $adapter->revalidateDispatch(
            $fresh,
            $plan->proposal(),
            $this->payloads->open($operation->result_ciphertext, $this->limits->get('result_bytes')),
        );
        $snapshot = $this->scope->restore($fresh, $plan);
        $artifact = $this->records->bound($operation, $plan, $artifactId);
        if ($requireAvailable && ! $this->available($artifact)) {
            throw new OperationException(OperationFailure::InvalidState);
        }

        return [$artifact, $plan, $snapshot, $authorization];
    }

    private function available(McpArtifact $artifact): bool
    {
        if ($artifact->state !== ArtifactState::Available || $artifact->invalidated_at !== null
            || $artifact->published_at === null || $artifact->bytes !== $artifact->planned_bytes || $artifact->effect_id === null
            || $artifact->expires_at->lte(now())) {
            return false;
        }
        $operation = McpOperation::query()->whereKey($artifact->operation_id)->first(['id', 'state', 'payload_pruned_at']);
        $effect = McpOutboxEffect::query()->whereKey($artifact->effect_id)->first(['id', 'operation_id', 'state', 'executor', 'position']);

        return $operation !== null && $operation->state === 'succeeded' && $operation->payload_pruned_at === null
            && $effect !== null && $effect->state === EffectState::Succeeded && $effect->operation_id === $operation->id
            && $effect->executor === ExportPlan::EXECUTOR && $effect->position === 1;
    }

    private function project(McpArtifact $artifact): stdClass
    {
        return $this->metadata->artifact([
            'artifact_id' => $artifact->id, 'workspace_id' => $artifact->workspace_id, 'form_id' => $artifact->form_id,
            'media_type' => $artifact->format->mediaType(), 'bytes' => $artifact->bytes,
            'created_at' => $artifact->created_at->utc()->format('Y-m-d\TH:i:s\Z'),
            'expires_at' => $artifact->expires_at->utc()->format('Y-m-d\TH:i:s\Z'), 'status' => 'available',
        ]);
    }
}
