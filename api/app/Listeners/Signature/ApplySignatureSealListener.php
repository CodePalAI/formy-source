<?php

declare(strict_types=1);

namespace App\Listeners\Signature;

use App\Events\Forms\FormSubmitted;
use App\Models\Forms\FormSubmission;
use App\Services\Signature\Seal\SignatureSealService;
use Illuminate\Contracts\Queue\ShouldBeEncrypted;
use Illuminate\Contracts\Queue\ShouldQueue;

/**
 * Requests optional external sealing of a freshly signed submission.
 *
 * Disabled by default; ordinary signing writes no seal metadata. The only
 * implemented provider is the explicit no-op `null` driver. Configuration and
 * provider errors propagate to Laravel's exception/queue reporting, never to
 * a success-shaped fallback.
 */
class ApplySignatureSealListener implements ShouldBeEncrypted, ShouldQueue
{
    public function __construct(private readonly SignatureSealService $service)
    {
    }

    public function handle(FormSubmitted $event): void
    {
        if (! config('signature.seal.enabled', false)) {
            return;
        }

        $submissionId = $event->data['submission_id'] ?? null;
        if (! $submissionId) {
            return;
        }

        $submission = FormSubmission::find((int) $submissionId);
        if ($submission === null || ! $submission->is_signed) {
            return;
        }

        $this->service->apply($submission);
    }
}
