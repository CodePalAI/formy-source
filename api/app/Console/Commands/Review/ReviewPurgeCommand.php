<?php

namespace App\Console\Commands\Review;

use App\Models\Review\ReviewDocument;
use App\Service\Review\ReviewEraser;
use App\Service\Review\ReviewStorage;
use Illuminate\Console\Command;

/**
 * Retention: a proposal past its `expires_at` (config `review.retention_days`,
 * set when it was dropped) loses its PDF, thumbnails and findings, and the
 * row itself; a proposal a person deleted is erased at once and its empty
 * row removed here a day later. Hourly.
 *
 *   php artisan review:purge [--dry-run]
 */
class ReviewPurgeCommand extends Command
{
    protected $signature = 'review:purge {--dry-run : Count what would go, delete nothing}';

    protected $description = 'Delete proposal reviews past their retention period, with every stored file.';

    public function handle(ReviewStorage $storage, ReviewEraser $eraser): int
    {
        $expired = ReviewDocument::withTrashed()->expired()->orderBy('expires_at')->limit(500)->get();
        $tombstones = ReviewDocument::onlyTrashed()->where('deleted_at', '<', now()->subDay())->limit(500)->get();

        if ($this->option('dry-run')) {
            $this->info("Would purge {$expired->count()} expired and {$tombstones->count()} deleted review(s).");

            return self::SUCCESS;
        }

        foreach ($expired as $document) {
            if (! $document->trashed()) {
                $eraser->erase($document);
            }
            $storage->deleteAll($document);
            $document->forceDelete();
        }
        foreach ($tombstones as $document) {
            $storage->deleteAll($document);
            $document->forceDelete();
        }

        $total = $expired->count() + $tombstones->count();
        if ($total > 0) {
            $this->info("Purged {$total} review(s).");
        }

        return self::SUCCESS;
    }
}
