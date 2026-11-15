<?php

declare(strict_types=1);

namespace App\Jobs\Form;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Services\Pdf\SubmissionPdfFreshness;
use App\Services\Pdf\SubmissionPdfPathResolver;
use App\Services\Pdf\SubmissionPdfRenderer;
use App\Services\Pdf\SubmissionPdfCache;
use App\Services\Pdf\SignedPdfArtifact;
use App\Services\Pdf\SignedResponseAmendedException;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Formy PDF feature — proactive submission PDF generation job.
 *
 * Dispatched after a submission is stored (Phase 2 wiring) so the PDF
 * artefact is available the moment the user requests a download — no
 * cold-render latency on the click. Idempotent: skips work when the
 * canonical artefact already exists on disk; safe to re-queue.
 *
 * Failures are retried by the queue without undoing the submission. Signed
 * artifacts fail closed if recorded bytes are missing or altered; only a
 * rendition that has never been recorded can be generated on demand.
 */
final class GenerateSubmissionPdfJob implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;
    use SerializesModels;

    /**
     * Queue connection retries — Browsershot transient failures are
     * common (Chromium spawn races, network blips). Three attempts with
     * default backoff is enough; stale submissions can always render
     * on-demand via the download route.
     */
    public int $tries = 3;

    public function __construct(public readonly int $submissionId)
    {
    }

    public function handle(SubmissionPdfRenderer $renderer): void
    {
        if (! config('pdf.enabled', false)) {
            return;
        }

        /** @var FormSubmission|null $submission */
        $submission = FormSubmission::query()->with('form')->find($this->submissionId);
        if ($submission === null) {
            return;
        }

        /** @var Form|null $form */
        $form = $submission->form;
        if ($form === null) {
            return;
        }

        if (SignedPdfArtifact::appliesTo($submission)) {
            try {
                app(SignedPdfArtifact::class)->ensure($form, $submission, $renderer);
            } catch (SignedResponseAmendedException) {
                // Changed after signing: there is no signed PDF of these
                // answers to make, on this attempt or a retry (FORMY-PHP-4T).
                Log::info('Formy PDF: signed response amended after signing, no signed PDF of its answers', [
                    'submission_id' => $this->submissionId,
                    'form_id' => $form->id,
                ]);
            }

            return;
        }

        $disk = (string) config('pdf.disk', config('filesystems.default'));
        $expectedPath = SubmissionPdfPathResolver::pathFor($form, $submission);

        // Idempotency, judged by the same rule the download route applies. The
        // two used to disagree: this job compared the artifact's mtime against
        // `submissions.updated_at` alone, while `SubmissionPdfFreshness` also
        // counts a participant signing — which does not necessarily touch the
        // submission row. A signed document therefore looked fresh here and
        // stale there, so the job skipped the work and every download re-ran
        // the render inline instead.
        $existing = (string) ($submission->pdf_path ?? '');
        if ($existing === $expectedPath && ! SubmissionPdfFreshness::isStale($submission, $disk, $existing)) {
            return;
        }

        try {
            $bytes = $renderer->renderSubmission($form, $submission);
        } catch (Throwable $exception) {
            Log::warning('Formy PDF generation failed', [
                'submission_id' => $this->submissionId,
                'form_id' => $form->id,
                'error' => $exception->getMessage(),
            ]);

            throw $exception;
        }

        app(SubmissionPdfCache::class)->store($form, $submission, $bytes);
    }

    /**
     * Is this form opted in to server-side PDF generation?
     *
     * The master gate applies to every rendition. A signed/routed record with
     * the certificate enabled is archived even without a delivery channel;
     * otherwise the form must enable PDF generation and a delivery channel.
     *
     * Shared with `GenerateSubmissionPdfListener` and the signing flow so that
     * every dispatcher agrees on who gets a PDF; a second copy of this rule
     * would drift and silently render for forms that never opted in.
     */
    public static function isEnabledFor(Form $form, ?FormSubmission $submission = null): bool
    {
        if (! config('pdf.enabled', false)) {
            return false;
        }

        $settings = (array) ($form->pdf_settings ?? []);

        if ($submission !== null && SignedPdfArtifact::appliesTo($submission)
            && ($settings['include_signature_certificate'] ?? false) === true) {
            return true;
        }

        if (empty($settings['enabled'])) {
            return false;
        }

        foreach (['attach_to_owner_email', 'attach_to_respondent_email', 'show_on_thank_you', 'include_in_drive_upload', 'append_to_chat'] as $key) {
            if (! empty($settings[$key])) {
                return true;
            }
        }

        // Webhooks toggle is an enum (`url`|`url+base64`|null).
        return ! empty($settings['include_in_webhooks']);
    }
}
