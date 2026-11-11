<?php

declare(strict_types=1);

namespace App\Services\Pdf;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\URL;
use Throwable;

/**
 * Formy PDF feature (Phase 2): mint a respondent-friendly signed PDF
 * URL for the thank-you page.
 *
 * The signed `open.forms.submissions.pdf` route accepts anonymous
 * callers (the URL signature is its only auth), so the same route the
 * owner uses also works for the respondent — provided we mint the URL
 * server-side at submission time and embed it in the response payload.
 *
 * Fail-soft by design: a missing config, missing settings, missing
 * submission, or signing error must NEVER block the submission flow.
 * Every failure path returns an empty array so the upstream response
 * is unchanged.
 *
 * The link names the stored response, so a form that offers it is
 * answered synchronously (`FormSubmissionProcessor::shouldProcessSynchronously`):
 * a response left to the queue has no id yet when the answer returns.
 *
 * NOTE: The render job is dispatched in parallel by
 * `GenerateSubmissionPdfListener`, from the queue. A respondent who
 * taps before it lands is not turned away: the streaming endpoint
 * renders on demand when no fresh copy is stored
 * (`FormSubmissionController::submissionPdf`), so the tap waits for
 * that render. The TTL (10 min default, capped at 1h) leaves time to
 * open the link a little later.
 */
final class ThankYouPagePdfPayload
{
    private const DEFAULT_TTL_SECONDS = 600;
    private const MAX_TTL_SECONDS = 3600;

    /**
     * Whether the thank-you page offers this form's respondents a PDF link.
     */
    public static function isOffered(Form $form): bool
    {
        if (! config('pdf.enabled', false)) {
            return false;
        }

        $settings = (array) ($form->pdf_settings ?? []);

        return ! empty($settings['enabled']) && ! empty($settings['show_on_thank_you']);
    }

    /**
     * Build the response-side payload (`['pdf_url' => ..., 'pdf_expires_in' => ...]`)
     * for the answer endpoint. Returns an empty array when the
     * thank-you channel is disabled or any precondition fails.
     */
    public static function buildPayload(Form $form, ?int $submissionId): array
    {
        if (! self::isOffered($form)) {
            return [];
        }

        if (! $submissionId) {
            return [];
        }

        try {
            $submission = FormSubmission::find($submissionId);
            if (! $submission) {
                return [];
            }

            $ttl = (int) config('pdf.thank_you_url_ttl_seconds', self::DEFAULT_TTL_SECONDS);
            $ttl = max(60, min(self::MAX_TTL_SECONDS, $ttl));

            return [
                'pdf_url' => URL::temporaryPublicSignedRoute(
                    'open.forms.submissions.pdf',
                    now()->addSeconds($ttl),
                    ['form' => $form->id, 'submission' => $submission->id]
                ),
                'pdf_expires_in' => $ttl,
            ];
        } catch (Throwable $e) {
            Log::warning('Formy PDF: thank-you payload mint failed', [
                'form_id' => $form->id ?? null,
                'submission_id' => $submissionId,
                'error' => $e->getMessage(),
            ]);
            return [];
        }
    }
}
