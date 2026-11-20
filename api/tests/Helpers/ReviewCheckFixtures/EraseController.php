<?php

namespace Tests\Helpers\ReviewCheckFixtures;

use App\Models\Review\ReviewDocument;
use App\Service\Review\ReviewEraser;

/** Uses a Review service that queues nothing, so it is no check route. */
class EraseController
{
    public function destroy(ReviewDocument $document, ReviewEraser $eraser): void
    {
        $eraser->erase($document);
    }
}
