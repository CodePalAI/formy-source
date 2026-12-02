<?php

namespace App\Service\Review;

use App\Models\Review\ReviewDocument;

/**
 * Erasing one review: what "מחיקה עכשיו" and retention both do. Kept out of
 * the controller, so the purge and any other caller need not name a class
 * that queues checks.
 */
class ReviewEraser
{
    public function __construct(private ReviewStorage $storage)
    {
    }

    public function erase(ReviewDocument $document): void
    {
        $this->storage->deleteAll($document);
        $document->findings()->delete();
        $document->forceFill([
            'storage_path' => null, 'pages' => null, 'form' => null, 'people' => null, 'agent' => null,
            'summary_he' => null, 'agent_message_he' => null, 'checks' => null, 'comparison' => null,
            'progress' => null, 'search_terms' => null, 'filename' => 'deleted.pdf',
            'status' => $document->status === ReviewDocument::STATUS_DONE ? ReviewDocument::STATUS_DONE : ReviewDocument::STATUS_FAILED,
        ])->save();
        $document->delete();
    }
}
