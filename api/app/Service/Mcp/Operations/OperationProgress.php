<?php

namespace App\Service\Mcp\Operations;

use App\Models\Mcp\McpOperation;
use App\Service\Mcp\Schemas\JobState;

final class OperationProgress
{
    public static function refresh(McpOperation $operation): void
    {
        $effects = $operation->effects()->get(['state']);
        if ($effects->isEmpty()) {
            return;
        }
        $count = fn (EffectState $state): int => $effects->where('state', $state)->count();
        $success = $count(EffectState::Succeeded) + $count(EffectState::Delivered);
        $next = match (true) {
            $count(EffectState::Leased) + $count(EffectState::Sending) > 0 => JobState::Running,
            $count(EffectState::Pending) > 0 => $operation->started_at === null ? JobState::Queued : JobState::Running,
            $count(EffectState::Uncertain) > 0 => JobState::Uncertain,
            $success > 0 && $success < $effects->count() && $count(EffectState::Accepted) === 0 => JobState::PartiallySucceeded,
            $count(EffectState::Accepted) > 0 => JobState::Accepted,
            $count(EffectState::Delivered) === $effects->count() => JobState::Delivered,
            $success === $effects->count() => JobState::Succeeded,
            $count(EffectState::Failed) > 0 => JobState::Failed,
            $operation->failure_code === OperationFailure::Revoked => JobState::Revoked,
            $operation->failure_code === OperationFailure::Expired => JobState::Expired,
            $operation->failure_code === OperationFailure::StaleProposal => JobState::Stale,
            default => JobState::Cancelled,
        };
        OperationTransitions::move($operation, $next, $operation->failure_code);
    }
}
