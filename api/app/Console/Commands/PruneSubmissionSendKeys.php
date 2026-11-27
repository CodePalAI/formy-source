<?php

namespace App\Console\Commands;

use App\Models\Forms\FormSubmissionSendKey;
use App\Service\Forms\Submissions\PublicSendKey;
use Illuminate\Console\Command;

/**
 * Forget public send keys past their life (PublicSendKey::LIFETIME_DAYS). A
 * browser stops repeating a send under its key a day before that, so no try
 * it still makes can find its key gone and store the response twice.
 */
class PruneSubmissionSendKeys extends Command
{
    private const BATCH = 1000;

    protected $signature = 'forms:prune-send-keys';

    protected $description = 'Delete public send keys older than their lifetime';

    public function handle(): int
    {
        $cutoff = now()->subDays(PublicSendKey::LIFETIME_DAYS);
        $deleted = 0;

        do {
            $ids = FormSubmissionSendKey::query()
                ->where('created_at', '<', $cutoff)
                ->orderBy('id')
                ->limit(self::BATCH)
                ->pluck('id');

            if ($ids->isNotEmpty()) {
                $deleted += FormSubmissionSendKey::query()->whereIn('id', $ids)->delete();
            }
        } while ($ids->count() === self::BATCH);

        $this->info("Deleted {$deleted} send key(s) older than " . PublicSendKey::LIFETIME_DAYS . ' days.');

        return self::SUCCESS;
    }
}
