<?php

declare(strict_types=1);

namespace App\Listeners\Evidence;

use App\Events\Evidence\EvidenceRequestCompleted;
use Illuminate\Support\Facades\Cache;

final class CountEvidenceCompletion
{
    public function handle(EvidenceRequestCompleted $event): void
    {
        Cache::increment('evidence:completed:' . now()->toDateString());
    }
}
