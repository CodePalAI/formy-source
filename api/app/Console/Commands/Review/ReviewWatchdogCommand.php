<?php

namespace App\Console\Commands\Review;

use App\Models\Review\ReviewDocument;
use App\Service\Review\ReviewFailure;
use App\Service\Review\ReviewPersister;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Queue;
use Throwable;

/**
 * Every minute: a proposal whose check stopped moving (its worker died, the
 * queue lost it) is marked failed with a message that says so, instead of
 * spinning forever — a failure must never look like a check in progress.
 * Logs the review queue's depth ("ReviewQueueDepth 3").
 */
class ReviewWatchdogCommand extends Command
{
    protected $signature = 'review:watchdog';

    protected $description = 'Fail proposal reviews whose job stopped reporting progress.';

    public function handle(ReviewPersister $persister): int
    {
        try {
            Log::info('ReviewQueueDepth ' . Queue::size((string) config('review.queue', 'review')));
        } catch (Throwable) {
            // Depth is informational.
        }

        $stale = now()->subMinutes(max(2, (int) config('review.stale_after_minutes', 8)));
        $stuck = ReviewDocument::query()
            ->whereIn('status', [ReviewDocument::STATUS_QUEUED, ReviewDocument::STATUS_PROCESSING])
            ->where('updated_at', '<', $stale)
            ->limit(200)
            ->get();

        foreach ($stuck as $document) {
            $persister->failed($document, 'timeout', ReviewFailure::MESSAGES['timeout']);
        }
        if ($stuck->isNotEmpty()) {
            $this->info("Failed {$stuck->count()} stuck review(s).");
        }

        return self::SUCCESS;
    }
}
