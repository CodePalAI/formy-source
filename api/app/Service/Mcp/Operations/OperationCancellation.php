<?php

namespace App\Service\Mcp\Operations;

use App\Models\Mcp\McpOperation;
use App\Service\Mcp\Approvals\ApprovalState;
use App\Service\Mcp\Schemas\JobState;

final class OperationCancellation
{
    public function locked(McpOperation $operation, OperationFailure $reason): void
    {
        if (! in_array($operation->state, ['awaiting_approval', 'queued', 'running'], true)) {
            return;
        }
        $operation->cancel_requested_at ??= now();
        $operation->failure_code = $reason;
        $operation->save();
        $approval = $operation->approval()->lockForUpdate()->first();
        if ($approval !== null && $approval->state === ApprovalState::Pending) {
            $approval->state = match ($reason) {
                OperationFailure::Revoked => ApprovalState::Revoked,
                OperationFailure::Expired, OperationFailure::ApprovalExpired => ApprovalState::Expired,
                OperationFailure::StaleProposal => ApprovalState::Stale,
                default => ApprovalState::Cancelled,
            };
            $approval->decision_hash = null;
            $approval->handoff_ciphertext = null;
            $approval->decided_at = now();
            $approval->save();
        }
        foreach ($operation->effects()->lockForUpdate()->get() as $effect) {
            if (in_array($effect->state, [EffectState::Pending, EffectState::Leased], true)) {
                $effect->state = EffectState::Cancelled;
                $effect->failure_code = $reason;
                $effect->fence++;
                $effect->lease_until = null;
                $effect->completed_at = now();
                $effect->save();
            }
        }
        if ($operation->committed_at === null || ! $operation->effects()->exists()) {
            OperationTransitions::move($operation, match ($reason) {
                OperationFailure::Revoked => JobState::Revoked,
                OperationFailure::Expired, OperationFailure::ApprovalExpired => JobState::Expired,
                OperationFailure::StaleProposal => JobState::Stale,
                default => JobState::Cancelled,
            }, $reason);
        } else {
            OperationProgress::refresh($operation);
        }
    }
}
