<?php

declare(strict_types=1);

namespace App\Listeners\Formy;

use App\Events\Forms\FormSubmitted;
use App\Jobs\Form\GenerateSubmissionPdfJob;
use App\Models\Forms\FormSubmission;
use Illuminate\Contracts\Queue\ShouldBeEncrypted;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Support\Facades\Log;

/**
 * Formy PDF feature — Phase 2 spine.
 *
 * Whenever a submission lands on a form whose owner has any PDF delivery
 * channel enabled (or the master config gate is on), enqueue the
 * server-side renderer so the artifact is available for downstream
 * delivery (email attachment, thank-you download, webhook payload).
 *
 * The listener is intentionally cheap: it only checks the master config
 * gate and the per-form `pdf_settings` JSON, then dispatches the
 * underlying job. The job itself is idempotent — re-running it after a
 * successful render is a no-op (compares storage mtime to submission
 * `updated_at`).
 *
 * Registered via `Event::listen` in `App\Providers\AppServiceProvider`
 * so we avoid touching the upstream `EventServiceProvider` file
 * (which is not allowlisted in PATCHES.md).
 */
class GenerateSubmissionPdfListener implements ShouldBeEncrypted, ShouldQueue
{
    public function __construct()
    {
        //
    }

    public function handle(FormSubmitted $event): void
    {
        if (! config('pdf.enabled', false)) {
            return;
        }

        $submissionId = $event->data['submission_id'] ?? null;
        if (! $submissionId) {
            // Without a submission id we cannot persist the artifact;
            // log so this surfaces in observability and bail. No retry.
            Log::warning('Formy PDF: FormSubmitted event missing submission_id', [
                'form_id' => $event->form->id ?? null,
            ]);
            return;
        }

        // Two-tier opt-in: the form owner must flip the master `enabled`
        // toggle in the editor *and* enable at least one delivery channel.
        // This avoids unbounded artifact growth on workspaces that haven't
        // opted in, and keeps the master config gate as a global kill switch.
        //
        // The rule itself lives on the job because the signing flow dispatches
        // it too, and two copies would drift.
        if ($event->form === null) {
            return;
        }
        if (! GenerateSubmissionPdfJob::isEnabledFor($event->form)) {
            $submission = FormSubmission::find((int) $submissionId);
            if ($submission === null || ! GenerateSubmissionPdfJob::isEnabledFor($event->form, $submission)) {
                return;
            }
        }

        GenerateSubmissionPdfJob::dispatch((int) $submissionId);
    }
}
