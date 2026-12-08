<?php

namespace App\Service\Mcp\Artifacts;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Mcp\McpArtifact;
use App\Models\Mcp\McpConnection;
use App\Models\Mcp\McpExecutionGrant;
use App\Models\Mcp\McpExportSource;
use App\Models\Mcp\McpOperation;
use App\Models\Mcp\McpOutboxEffect;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Operations\EffectState;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationMaintenance;
use App\Service\Mcp\Operations\StoredOperation;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final readonly class ArtifactMaintenance
{
    public function __construct(
        private OperationMaintenance $operations,
        private EncryptedArtifactStore $store,
        private McpCredentialValidator $credentials,
        private StoredOperation $stored,
    ) {
    }

    public function erasedSubmission(int $formId, int $submissionId, int $limit = 100): int
    {
        $this->outsideTransaction($limit);
        if ($formId < 1 || $submissionId < 1
            || FormSubmission::query()->where('form_id', $formId)->whereKey($submissionId)->exists()) {
            throw new OperationException(OperationFailure::InvalidState);
        }

        return $this->eraseSources(McpExportSource::query()->where('form_id', $formId)->whereJsonContains('row_ids', $submissionId), $limit);
    }

    public function erasedForm(int $formId, int $limit = 100): int
    {
        $this->outsideTransaction($limit);
        if ($formId < 1 || Form::query()->whereKey($formId)->exists()) {
            throw new OperationException(OperationFailure::InvalidState);
        }

        return $this->eraseSources(McpExportSource::query()->where('form_id', $formId), $limit);
    }

    public function revokedConnection(string $connectionId, int $limit = 100): int
    {
        $this->outsideTransaction($limit);
        if (! Str::isUuid($connectionId) || McpConnection::query()->whereKey($connectionId)->whereNull('revoked_at')->exists()) {
            throw new OperationException(OperationFailure::InvalidState);
        }

        return $this->eraseOperations(McpOperation::query()->where('connection_id', $connectionId), $limit);
    }

    public function supersededConsent(string $connectionId, int $limit = 100): int
    {
        $this->outsideTransaction($limit);
        if (! Str::isUuid($connectionId)) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $connection = McpConnection::query()->find($connectionId, ['id', 'consent_version', 'revoked_at']);
        if ($connection === null || $connection->revoked_at !== null) {
            return $this->revokedConnection($connectionId, $limit);
        }
        if ($connection->consent_version < 1) {
            throw new OperationException(OperationFailure::InvalidState);
        }

        // Consent versions only advance, so a matched immutable origin cannot become current again.
        $query = McpOperation::query()->where('connection_id', $connectionId)
            ->whereExists(fn ($query) => $query->selectRaw('1')->from('mcp_consents as source_consent')
                ->whereColumn('source_consent.id', 'mcp_operations.consent_id')
                ->whereColumn('source_consent.connection_id', 'mcp_operations.connection_id')
                ->whereColumn('source_consent.version', 'mcp_operations.consent_version')
                ->where('source_consent.version', '<', $connection->consent_version));

        return $this->eraseOperations($query, $limit);
    }

    public function prunedOperation(string $operationId): void
    {
        $this->outsideTransaction();
        if (! Str::isUuid($operationId)
            || McpOperation::query()->whereKey($operationId)->whereNull('payload_pruned_at')->exists()) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $artifactId = DB::transaction(function () use ($operationId): ?string {
            $artifact = McpArtifact::query()->where('operation_id', $operationId)->lockForUpdate()->first();
            if ($artifact !== null && ! in_array($artifact->state, [ArtifactState::Purging, ArtifactState::Purged], true)) {
                $artifact->state = ArtifactState::Purging;
                $artifact->invalidated_at ??= now();
                $artifact->failure_code ??= ArtifactFailure::OriginUnavailable;
                $artifact->next_check_at = now();
                $artifact->save();
            }
            McpExportSource::query()->whereKey($operationId)->delete();

            return $artifact?->id;
        });
        if ($artifactId !== null) {
            $this->purge($artifactId);
        }
    }

    public function invalidate(string $artifactId, ArtifactFailure $failure): void
    {
        $this->outsideTransaction();
        if (! Str::isUuid($artifactId)) {
            throw new OperationException(OperationFailure::InvalidInput);
        }
        DB::transaction(function () use ($artifactId, $failure): void {
            $artifact = McpArtifact::query()->whereKey($artifactId)->lockForUpdate()->first();
            if ($artifact === null) {
                throw new OperationException(OperationFailure::NotFound);
            }
            if ($artifact->state === ArtifactState::Purged) {
                return;
            }
            $artifact->state = ArtifactState::Purging;
            $artifact->invalidated_at ??= now();
            $artifact->failure_code ??= $failure;
            $artifact->next_check_at = now();
            $artifact->save();
        });
        $this->purge($artifactId);
    }

    /** No namespace scans and no deletion of tombstones: a delayed writer still has an owned cleanup key. */
    public function purge(string $artifactId): void
    {
        $this->outsideTransaction();
        $artifact = DB::transaction(function () use ($artifactId): McpArtifact {
            $artifact = McpArtifact::query()->whereKey($artifactId)->lockForUpdate()->first()
                ?? throw new OperationException(OperationFailure::NotFound);
            if (! in_array($artifact->state, [ArtifactState::Purging, ArtifactState::Purged], true)) {
                throw new OperationException(OperationFailure::InvalidState);
            }
            $artifact->next_check_at = now()->addMinutes(5);
            $artifact->save();

            return $artifact;
        });
        $this->store->delete($artifact->id);
        DB::transaction(function () use ($artifactId): void {
            $artifact = McpArtifact::query()->whereKey($artifactId)->lockForUpdate()->firstOrFail();
            if ($artifact->state === ArtifactState::Purging) {
                $artifact->state = ArtifactState::Purged;
                $artifact->purged_at = now();
                $artifact->save();
            }
        });
    }

    /** @return array{sources:int,artifacts:int} */
    public function run(int $limit = 100): array
    {
        $this->outsideTransaction($limit);
        $sources = McpExportSource::query()->where('next_check_at', '<=', now())->orderBy('next_check_at')->orderBy('operation_id')->limit($limit)->get();
        foreach ($sources as $source) {
            $source->next_check_at = now()->addMinutes(5)->min($source->expires_at);
            $source->save();
            $operation = McpOperation::query()->find($source->operation_id);
            if ($operation === null || $operation->payload_pruned_at !== null) {
                $this->prunedOperation($source->operation_id);

                continue;
            }
            $form = Form::query()->whereKey($source->form_id)->where('workspace_id', $source->workspace_id)->first(['id', 'definition_revision']);
            $revoked = McpExecutionGrant::query()->where('operation_id', $operation->id)->whereNotNull('revoked_at')->exists();
            $connection = McpConnection::query()->whereKey($operation->connection_id)->first(['id', 'revoked_at']);
            $rows = FormSubmission::query()->where('form_id', $source->form_id)->whereIn('id', $source->row_ids)->where('status', 'completed')->count();
            if ($source->expires_at->lte(now()) || $operation->user_id === null || $operation->expires_at->lte(now())
                || $operation->retain_until->lte(now()) || $revoked || $form === null
                || $connection === null || $connection->revoked_at !== null
                || $this->pendingAuthorityLost($operation)
                || $form->definition_revision !== $source->definition_revision || $rows !== count($source->row_ids)
                || in_array($operation->state, ['denied', 'failed', 'cancelled', 'uncertain', 'expired', 'revoked', 'stale'], true)) {
                $this->eraseOperation($operation->id);
            }
        }
        $artifacts = McpArtifact::query()->where('next_check_at', '<=', now())->orderBy('next_check_at')->orderBy('id')->limit($limit)->get(['id', 'operation_id', 'state', 'expires_at', 'effect_id']);
        foreach ($artifacts as $artifact) {
            if (in_array($artifact->state, [ArtifactState::Purging, ArtifactState::Purged], true)) {
                $this->purge($artifact->id);

                continue;
            }
            $operation = McpOperation::query()->find($artifact->operation_id);
            $effect = $artifact->effect_id === null ? null : McpOutboxEffect::query()->find($artifact->effect_id);
            if ($operation === null || $operation->payload_pruned_at !== null) {
                $this->prunedOperation($artifact->operation_id);
            } elseif ($artifact->expires_at->lte(now())) {
                $this->eraseOperation($artifact->operation_id);
            } elseif ($effect !== null && $effect->state->terminal() && $effect->state !== EffectState::Succeeded) {
                $this->invalidate($artifact->id, ArtifactFailure::ExecutionIncomplete);
            } else {
                McpArtifact::query()->whereKey($artifact->id)->update(['next_check_at' => now()->addMinutes(5)->min($artifact->expires_at)]);
            }
        }

        return ['sources' => $sources->count(), 'artifacts' => $artifacts->count()];
    }

    private function eraseSources(Builder $query, int $limit): int
    {
        $ids = $query->orderBy('operation_id')->limit($limit)->pluck('operation_id');
        foreach ($ids as $id) {
            $this->eraseOperation($id);
        }

        return $ids->count();
    }

    private function eraseOperations(Builder $query, int $limit): int
    {
        $ids = $query->where('operation_type', 'submissions.export')->whereNull('payload_pruned_at')
            ->orderBy('id')->limit($limit)->pluck('id');
        foreach ($ids as $id) {
            $this->eraseOperation($id);
        }

        return $ids->count();
    }

    private function eraseOperation(string $operationId): void
    {
        $operation = McpOperation::query()->find($operationId);
        if ($operation !== null && $operation->payload_pruned_at === null) {
            $this->operations->erase($operation);
        }
        $this->prunedOperation($operationId);
    }

    private function pendingAuthorityLost(McpOperation $operation): bool
    {
        if ($operation->committed_at !== null) {
            return false;
        }
        try {
            $this->credentials->fromReference($this->stored->reference($operation));
        } catch (McpOAuthException $failure) {
            if (! in_array($failure->status, [401, 403], true) && $failure->error !== 'invalid_grant') {
                throw $failure;
            }

            return true;
        }

        return false;
    }

    private function outsideTransaction(int $limit = 100): void
    {
        if ($limit < 1 || $limit > 100) {
            throw new OperationException(OperationFailure::InvalidInput);
        }
        if (DB::transactionLevel() !== 0) {
            throw new OperationException(OperationFailure::InvalidState);
        }
    }
}
