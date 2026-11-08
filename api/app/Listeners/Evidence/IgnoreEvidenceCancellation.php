<?php

declare(strict_types=1);

namespace App\Listeners\Evidence;

use App\Events\Evidence\EvidenceRequestCancelled;

final class IgnoreEvidenceCancellation
{
    public function handle(EvidenceRequestCancelled $event): void
    {
        // No email for cancellations by contract.
    }
}
