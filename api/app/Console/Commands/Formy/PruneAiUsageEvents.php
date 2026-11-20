<?php

namespace App\Console\Commands\Formy;

use App\Models\AI\AiUsageEvent;
use Illuminate\Console\Command;

/**
 * Delete usage rows older than `ai_usage.retention_days`.
 *
 * A row holds ids and counts, nothing an author wrote, but it still ties an
 * account to what it did, so it is not kept forever.
 */
class PruneAiUsageEvents extends Command
{
    private const BATCH = 1000;

    protected $signature = 'formy:ai-usage-prune {--dry-run : Count what would be deleted without deleting it}';

    protected $description = 'Delete AI usage rows older than the retention window';

    public function handle(): int
    {
        $days = max(1, (int) config('ai_usage.retention_days', 395));
        $cutoff = now()->subDays($days);
        $expired = AiUsageEvent::query()->where('created_at', '<', $cutoff);

        if ($this->option('dry-run')) {
            $this->info("Would delete {$expired->count()} AI usage row(s) older than {$days} days.");

            return self::SUCCESS;
        }

        $deleted = 0;

        do {
            $ids = AiUsageEvent::query()
                ->where('created_at', '<', $cutoff)
                ->orderBy('id')
                ->limit(self::BATCH)
                ->pluck('id');

            if ($ids->isNotEmpty()) {
                $deleted += AiUsageEvent::query()->whereIn('id', $ids)->delete();
            }
        } while ($ids->count() === self::BATCH);

        $this->info("Deleted {$deleted} AI usage row(s) older than {$days} days.");

        return self::SUCCESS;
    }
}
