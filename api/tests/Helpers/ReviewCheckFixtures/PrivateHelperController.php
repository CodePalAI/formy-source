<?php

namespace Tests\Helpers\ReviewCheckFixtures;

use App\Jobs\Review\RunProposalReview;

/** Queues from a private helper that its routed method calls. */
class PrivateHelperController
{
    public function again(string $document): void
    {
        $this->queue($document);
    }

    private function queue(string $document): void
    {
        RunProposalReview::dispatch($document);
    }
}
