<?php

namespace App\Jobs\Middleware;

use App\Models\Forms\AI\AiFormCompletion;
use App\Service\AI\Usage\AiUsageAttribution;
use App\Service\AI\Usage\AiUsageMeter;
use Closure;

/**
 * Attributes every AI call a job makes to the completion it is working on.
 *
 * A job reaches the provider through prompts and completers several layers
 * down, none of which know which completion, account or plan they are serving.
 * Wrapping the job is the one place that does.
 */
final class AttributesAiUsage
{
    public function handle(object $job, Closure $next): mixed
    {
        $meter = AiUsageMeter::instance();
        $completion = property_exists($job, 'completion') ? $job->completion : null;

        if ($meter === null || ! $completion instanceof AiFormCompletion) {
            return $next($job);
        }

        return $meter->within(AiUsageAttribution::forCompletion($completion), fn () => $next($job));
    }
}
