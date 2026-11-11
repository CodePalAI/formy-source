<?php

declare(strict_types=1);

namespace App\Services\Pdf;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Service\Observability\FailOpenReporter;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\URL;
use Throwable;

/**
 * Formy PDF feature (Phase 2): decorate the upstream webhook payload
 * (`AbstractIntegrationHandler::formatWebhookData`) with a `pdf_url`
 * and/or `pdf_base64` artifact when the form has opted in via
 * `pdf_settings.include_in_webhooks`.
 *
 * The decorator is intentionally *single-call* and *fail-soft*: it
 * never throws, so a missing artifact, signing error, or storage hiccup
 * cannot break webhook delivery — the canonical submission payload
 * still reaches Zapier / Make / n8n / custom endpoints. Failures are
 * reported to Sentry through FailOpenReporter, never thrown.
 *
 * Allowlist note: the host method `formatWebhookData` is upstream code
 * (and not in `PATCHES.md`); this class lives entirely in the Formy
 * namespace. The single-line call site in `AbstractIntegrationHandler`
 * is the only upstream-touching change required and is documented in
 * `PATCHES.md`.
 */
final class WebhookPdfPayloadDecorator
{
    /**
     * Decorate the upstream webhook data array with PDF artifacts when
     * `pdf_settings.enabled` is true and `include_in_webhooks` is
     * either `'url'` or `'url+base64'`.
     *
     * Returns the original `$data` untouched if any precondition fails
     * (master config off, settings off, no submission_id, no artifact,
     * etc.) — webhook delivery must never depend on PDF readiness.
     */
    public static function decorate(array $data, Form $form): array
    {
        if (! config('pdf.enabled', false)) {
            return $data;
        }

        $settings = (array) ($form->pdf_settings ?? []);
        if (empty($settings['enabled'])) {
            return $data;
        }

        $mode = $settings['include_in_webhooks'] ?? null;
        if ($mode !== 'url' && $mode !== 'url+base64') {
            return $data;
        }

        $submissionId = $data['submission_id'] ?? null;
        if (! $submissionId) {
            return $data;
        }

        try {
            /** @var FormSubmission|null $submission */
            $submission = FormSubmission::find($submissionId);
            if (! $submission || empty($submission->pdf_path)) {
                return $data;
            }

            $ttl = max(60, (int) config('pdf.download_url_ttl_seconds', 60));
            $data['pdf_url'] = URL::temporaryPublicSignedRoute(
                'open.forms.submissions.pdf',
                now()->addSeconds($ttl),
                ['form' => $form->id, 'submission' => $submission->id]
            );

            if ($mode === 'url+base64') {
                $disk = Storage::disk(config('pdf.disk'));
                if ($disk->exists($submission->pdf_path)) {
                    $bytes = SignedPdfArtifact::appliesTo($submission)
                        ? SignedPdfArtifact::readCurrentBytes($submission)
                        : $disk->get($submission->pdf_path);
                    if ($bytes !== null && $bytes !== '') {
                        $data['pdf_base64'] = base64_encode($bytes);
                    }
                }
            }
        } catch (Throwable $e) {
            // The payload still goes out, without the artifact. Say so in
            // Sentry: an automation such as the monday.com guide's Make
            // scenario would otherwise fill its PDF column with nothing, and
            // nobody would be told.
            FailOpenReporter::report(
                $e,
                'pdf.webhook_attachment',
                'An automation received this response without the PDF link the form asks for.',
                [
                    'form_id' => $form->id ?? null,
                    'submission_id' => $submissionId,
                    'mode' => $mode,
                ]
            );
        }

        return $data;
    }
}
