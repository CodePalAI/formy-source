<?php

namespace App\Service\Mcp\Operations;

use App\Models\Mcp\McpOperation;
use App\Service\Mcp\Schemas\JobState;

final class OperationTransitions
{
    public static function move(McpOperation $operation, JobState $next, ?OperationFailure $failure = null): void
    {
        $current = JobState::from($operation->state);
        $allowed = match ($current) {
            JobState::AwaitingApproval => [JobState::Queued, JobState::Succeeded, JobState::Denied, JobState::Expired, JobState::Revoked, JobState::Stale, JobState::Cancelled],
            JobState::Queued, JobState::Running => [
                JobState::Running, JobState::Accepted, JobState::Delivered, JobState::Succeeded,
                JobState::PartiallySucceeded, JobState::Failed, JobState::Cancelled, JobState::Uncertain,
                JobState::Expired, JobState::Revoked, JobState::Stale,
            ],
            JobState::Accepted => [JobState::Delivered, JobState::Succeeded, JobState::PartiallySucceeded, JobState::Failed, JobState::Uncertain],
            default => [],
        };
        if ($next !== $current && ! in_array($next, $allowed, true)) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $operation->state = $next->value;
        $operation->failure_code = $failure;
        if ($next === JobState::Running) {
            $operation->started_at ??= now();
        }
        if (! in_array($next, [JobState::AwaitingApproval, JobState::Queued, JobState::Running], true)) {
            $operation->completed_at ??= now();
        }
        $operation->save();
    }
}
