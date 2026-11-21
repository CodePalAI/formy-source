<?php

namespace App\Jobs\Middleware;

use App\Models\Studio\StudioRun;
use App\Models\Studio\StudioRunItem;
use App\Service\AI\Usage\AiUsageMeter;
use App\Service\Studio\StudioAiUsage;
use Closure;
use Throwable;

/**
 * Logs the model calls a Studio run's background work makes (classifying
 * occurrences, previewing, applying) against the run's workspace and the
 * person who asked for it. These calls are free under a contract: the run
 * was charged once when it was asked for.
 */
final class AttributesStudioAiUsage
{
    public function handle(object $job, Closure $next): mixed
    {
        if (AiUsageMeter::instance() === null) {
            return $next($job);
        }

        [$userId, $workspaceId] = self::owner($job);
        if ($workspaceId === null) {
            return $next($job);
        }

        return StudioAiUsage::within($userId, $workspaceId, fn () => $next($job));
    }

    /**
     * @return array{0: ?int, 1: ?int}
     */
    private static function owner(object $job): array
    {
        try {
            $runId = property_exists($job, 'runId') ? $job->runId : null;
            if ($runId === null && property_exists($job, 'itemId')) {
                $runId = StudioRunItem::query()->whereKey($job->itemId)->value('run_id');
            }
            $run = is_string($runId) ? StudioRun::query()->select(['id', 'workspace_id', 'created_by'])->find($runId) : null;

            return [$run?->created_by, $run?->workspace_id];
        } catch (Throwable) {
            return [null, null];
        }
    }
}
