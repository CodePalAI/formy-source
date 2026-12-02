<?php

namespace App\Service\Mcp\Operations;

use App\Events\Mcp\McpOperationPayloadPruned;
use App\Models\Mcp\McpApproval;
use App\Models\Mcp\McpExecutionGrant;
use App\Models\Mcp\McpOperation;
use App\Models\Mcp\McpOutboxEffect;
use App\Service\Mcp\Approvals\ApprovalState;
use App\Service\Mcp\Lifecycle\FormCreationClaims;
use App\Service\Mcp\Schemas\Cancellation\CancellationSchemas;
use Illuminate\Support\Facades\DB;

final readonly class OperationMaintenance
{
    public function __construct(
        private OperationLock $locks,
        private OperationCancellation $cancellation,
        private OutboxWorker $worker,
    ) {
    }

    public function run(int $limit = 100): array
    {
        $this->validateLimit($limit);
        $recovered = 0;
        $expired = 0;
        $pruned = 0;
        $erased = 0;
        foreach (McpOperation::query()->whereNull('user_id')->whereNull('payload_pruned_at')->orderBy('id')->limit($limit)->get() as $orphan) {
            $this->erase($orphan);
            $erased++;
        }
        $dependents = McpOperation::query()->where('operation_type', CancellationSchemas::OPERATION)
            ->whereNotNull('subject_operation_id')->whereNull('payload_pruned_at')
            ->whereNotExists(fn ($query) => $query->selectRaw('1')->from('mcp_operations as subject')
                ->whereColumn('subject.id', 'mcp_operations.subject_operation_id')
                ->whereNull('subject.payload_pruned_at')->where('subject.retain_until', '>', now()))
            ->orderBy('id')->limit($limit)->get();
        foreach ($dependents as $dependent) {
            $this->erase($dependent);
            $erased++;
        }
        foreach (app(FormCreationClaims::class)->pendingPrivacyOperations($limit) as $dependent) {
            $this->erase($dependent);
            $erased++;
        }
        $leases = McpOutboxEffect::query()->whereIn('state', [EffectState::Leased->value, EffectState::Sending->value])
            ->where('lease_until', '<=', now())->orderBy('lease_until')->limit($limit)->pluck('id');
        foreach ($leases as $id) {
            $this->worker->recover($id);
            $recovered++;
        }
        $operations = McpOperation::query()->whereIn('state', ['awaiting_approval', 'queued', 'running'])
            ->where(fn ($query) => $query->where('expires_at', '<=', now())->orWhereHas('approval', fn ($query) => $query
                ->where('state', ApprovalState::Pending->value)->where('expires_at', '<=', now())))
            ->orderBy('expires_at')->limit($limit)->get();
        foreach ($operations as $operation) {
            $this->invalidate($operation, OperationFailure::Expired);
            $expired++;
        }
        $operations = McpOperation::query()->where('retain_until', '<=', now())->whereNull('payload_pruned_at')
            ->orderBy('retain_until')->limit($limit)->get();
        foreach ($operations as $snapshot) {
            $this->locks->run($snapshot, function (McpOperation $operation) use (&$pruned): void {
                if ($operation->retain_until->isFuture() || $operation->payload_pruned_at !== null) {
                    return;
                }
                $this->eraseLocked($operation, OperationFailure::Expired);
                $pruned++;
            });
        }

        return ['recovered' => $recovered, 'expired' => $expired, 'pruned' => $pruned, 'erased' => $erased];
    }

    public function invalidate(McpOperation $operation, OperationFailure $reason): void
    {
        $this->locks->run($operation, fn (McpOperation $current) => $this->cancellation->locked($current, $reason));
    }

    public function revokeConnection(string $connectionId, int $limit = 100): int
    {
        $this->validateLimit($limit);
        $operations = McpOperation::query()->where('connection_id', $connectionId)
            ->whereIn('state', ['awaiting_approval', 'queued', 'running'])->whereNull('cancel_requested_at')
            ->orderBy('id')->limit($limit)->get();
        foreach ($operations as $operation) {
            $this->invalidate($operation, OperationFailure::Revoked);
        }

        return $operations->count();
    }

    /** Trusted privacy/deletion hook, never an MCP action or a provider rollback. */
    public function erase(McpOperation $snapshot): void
    {
        $this->locks->run($snapshot, fn (McpOperation $operation) => $this->eraseLocked($operation, OperationFailure::Revoked));
    }

    private function eraseLocked(McpOperation $operation, OperationFailure $reason): void
    {
        $this->cancellation->locked($operation, $reason);
        foreach ($operation->effects()->lockForUpdate()->get() as $effect) {
            if ($effect->state === EffectState::Sending) {
                $effect->state = EffectState::Uncertain;
                $effect->failure_code = OperationFailure::ProviderUncertain;
                $effect->fence++;
                $effect->lease_until = null;
                $effect->completed_at = now();
                $effect->save();
            }
        }
        if ($operation->effects()->exists()) {
            OperationProgress::refresh($operation);
        }
        $this->prune($operation);
    }

    private function prune(McpOperation $operation): void
    {
        $firstPrune = $operation->payload_pruned_at === null;
        McpExecutionGrant::where('operation_id', $operation->id)->update([
            'payload_ciphertext' => null, 'revoked_at' => now(), 'revocation_reason' => 'privacy_erased',
        ]);
        $operation->credential_ciphertext = null;
        $operation->request_ciphertext = null;
        $operation->proposal_ciphertext = null;
        $operation->result_ciphertext = null;
        $operation->payload_pruned_at = now();
        $operation->save();
        McpApproval::query()->where('operation_id', $operation->id)->update([
            'handoff_ciphertext' => null, 'decision_hash' => null, 'browser_session_hash' => null,
        ]);
        McpOutboxEffect::query()->where('operation_id', $operation->id)->update([
            'payload_ciphertext' => null, 'result_ciphertext' => null, 'payload_pruned_at' => now(),
        ]);
        $creation = app(FormCreationClaims::class)->pruneForOperation($operation);
        if ($creation !== null) {
            DB::afterCommit(fn () => $this->pruneCreationReceipts($creation));
        }
        if ($firstPrune) {
            event(new McpOperationPayloadPruned($operation->id));
            if ($operation->subject_operation_id === null) {
                DB::afterCommit(fn () => $this->pruneDependents($operation->id));
            }
        }
    }

    /** Reenters maintenance only after the source transaction and every old lock have ended. */
    public function pruneDependents(string $sourceId, int $limit = 100): int
    {
        $this->validateLimit($limit);
        if (DB::transactionLevel() !== 0) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        if (McpOperation::whereKey($sourceId)->whereNull('payload_pruned_at')->where('retain_until', '>', now())->exists()) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $dependents = McpOperation::query()->where('subject_operation_id', $sourceId)
            ->where('operation_type', CancellationSchemas::OPERATION)->whereNull('payload_pruned_at')
            ->orderBy('id')->limit($limit)->get();
        foreach ($dependents as $dependent) {
            $this->erase($dependent);
        }

        return $dependents->count();
    }

    private function validateLimit(int $limit): void
    {
        if ($limit < 1 || $limit > 500) {
            throw new OperationException(OperationFailure::InvalidInput);
        }
    }

    public function pruneCreationReceipts(string $claimId, int $limit = 100): int
    {
        $this->validateLimit($limit);
        if (DB::transactionLevel() !== 0 || ! \Illuminate\Support\Str::isUuid($claimId)) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $operations = app(FormCreationClaims::class)->pendingPrivacyOperations($limit, $claimId);
        foreach ($operations as $operation) {
            $this->erase($operation);
        }

        return count($operations);
    }
}
