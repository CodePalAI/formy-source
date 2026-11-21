<?php

namespace App\Service\Mcp\Artifacts;

use App\Models\Mcp\McpArtifact;
use App\Models\Mcp\McpOperation;
use App\Models\Mcp\McpOutboxEffect;
use App\Service\Mcp\Exports\ExportFormat;
use App\Service\Mcp\Exports\ExportPlan;
use App\Service\Mcp\Exports\ExportSources;
use App\Service\Mcp\Exports\RenderedExport;
use App\Service\Mcp\Operations\EffectState;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLimits;
use App\Service\Mcp\Operations\OperationPayloads;
use App\Service\Mcp\Schemas\JsonValue;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final readonly class ArtifactRecords
{
    public function __construct(private ExportSources $sources, private OperationPayloads $payloads, private OperationLimits $limits)
    {
    }

    public function create(McpOperation $operation, ExportPlan $plan): McpArtifact
    {
        if (DB::transactionLevel() < 1 || $operation->execution_authority_version !== 1
            || $operation->committed_at !== null || ! $operation->executionGrant()->exists()) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $source = $this->sources->forOperation($operation, $plan);
        $value = $plan->value();
        $this->assertProposal($operation, $plan);
        $artifact = new McpArtifact();
        $artifact->forceFill([
            'id' => (string) Str::uuid(), 'operation_id' => $operation->id,
            'connection_id' => $operation->connection_id, 'workspace_id' => $source->workspace_id, 'form_id' => $source->form_id,
            'state' => ArtifactState::Pending, 'format' => ExportFormat::from($value->arguments->format),
            'renderer_version' => $value->renderer_version, 'binding_hash' => $operation->binding_hash,
            'proposal_hash' => $operation->proposal_hash,
            'snapshot_hash' => hash('sha256', JsonValue::canonical($value->snapshot, $plan->limits->snapshot())),
            'content_hash' => $value->content_hash, 'planned_bytes' => $value->bytes, 'row_count' => count($value->snapshot->rows),
            'expires_at' => $source->expires_at, 'next_check_at' => now()->addMinutes(5)->min($source->expires_at),
        ])->save();

        return $artifact;
    }

    public function bound(McpOperation $operation, ExportPlan $plan, ?string $artifactId = null, bool $lock = false): McpArtifact
    {
        $query = McpArtifact::query()->where('operation_id', $operation->id);
        if ($lock) {
            if (DB::transactionLevel() < 1) {
                throw new OperationException(OperationFailure::InvalidState);
            }
            $query->lockForUpdate();
        }
        $artifact = $query->first();
        $value = $plan->value();
        $this->assertProposal($operation, $plan);
        $source = $this->sources->forOperation($operation, $plan);
        if ($artifact === null || ($artifactId !== null && $artifact->id !== $artifactId)
            || $artifact->connection_id !== $operation->connection_id || $artifact->workspace_id !== $source->workspace_id
            || $artifact->form_id !== $source->form_id || ! $artifact->expires_at->equalTo($source->expires_at)
            || $artifact->format->value !== $value->arguments->format || $artifact->renderer_version !== $value->renderer_version
            || $artifact->planned_bytes !== $value->bytes || $artifact->row_count !== count($value->snapshot->rows)
            || ! hash_equals($operation->binding_hash, $artifact->binding_hash)
            || ! hash_equals($operation->proposal_hash, $artifact->proposal_hash)
            || ! hash_equals($value->content_hash, $artifact->content_hash)
            || ! hash_equals(hash('sha256', JsonValue::canonical($value->snapshot, $plan->limits->snapshot())), $artifact->snapshot_hash)) {
            throw new OperationException(OperationFailure::PayloadUnavailable);
        }
        if ($artifact->expires_at->lte(now())) {
            throw new OperationException(OperationFailure::Expired);
        }

        return $artifact;
    }

    public function attach(McpArtifact $artifact, McpOutboxEffect $effect): void
    {
        if (DB::transactionLevel() < 1 || $effect->operation_id !== $artifact->operation_id
            || $effect->executor !== ExportPlan::EXECUTOR || $effect->position !== 1
            || $effect->state !== EffectState::Sending || $effect->lease_until === null || $effect->lease_until->lte(now())
            || ($artifact->effect_id !== null && $artifact->effect_id !== $effect->id)
            || ! in_array($artifact->state, [ArtifactState::Pending, ArtifactState::Available], true)
            || $artifact->invalidated_at !== null) {
            throw new OperationException(OperationFailure::LeaseLost);
        }
        if ($artifact->effect_id === null) {
            $artifact->effect_id = $effect->id;
            $artifact->save();
        }
    }

    public function publish(McpArtifact $artifact, RenderedExport $file): void
    {
        if (DB::transactionLevel() < 1 || $artifact->format !== $file->format
            || $artifact->planned_bytes !== $file->bytes || ! hash_equals($artifact->content_hash, $file->digest)
            || $artifact->invalidated_at !== null || $artifact->expires_at->lte(now())) {
            throw new OperationException(OperationFailure::PayloadUnavailable);
        }
        if ($artifact->state === ArtifactState::Available) {
            if ($artifact->bytes !== $file->bytes || $artifact->published_at === null) {
                throw new OperationException(OperationFailure::PayloadUnavailable);
            }

            return;
        }
        if ($artifact->state !== ArtifactState::Pending || $artifact->effect_id === null) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $artifact->state = ArtifactState::Available;
        $artifact->bytes = $file->bytes;
        $artifact->published_at = now();
        $artifact->next_check_at = now()->addMinutes(5)->min($artifact->expires_at);
        $artifact->save();
    }

    private function assertProposal(McpOperation $operation, ExportPlan $plan): void
    {
        if (! hash_equals($operation->proposal_hash, $this->payloads->digest($plan->proposal()->value(), $this->limits->get('proposal_bytes')))) {
            throw new OperationException(OperationFailure::PayloadUnavailable);
        }
    }
}
