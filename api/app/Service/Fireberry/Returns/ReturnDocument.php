<?php

namespace App\Service\Fireberry\Returns;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Services\Pdf\SignedPdfArtifact;
use App\Services\Pdf\SubmissionPdfCache;
use App\Services\Pdf\SubmissionPdfFreshness;
use App\Services\Pdf\SubmissionPdfPathResolver;
use App\Services\Pdf\SubmissionPdfRenderer;
use Illuminate\Support\Facades\Storage;
use Throwable;

/**
 * The submission's document, as bytes, for attaching to a Fireberry card.
 *
 * The same choice the owner's download makes: a signed document's sealed
 * artifact when there is one, else the cached render while it is fresh,
 * else a fresh render. Returns null when PDFs are off or rendering fails —
 * the fields still go back to the card; the file waits for a retry.
 */
final class ReturnDocument
{
    public static function bytes(Form $form, FormSubmission $submission): ?string
    {
        if (! config('pdf.enabled', false)) {
            return null;
        }

        $renderer = app(SubmissionPdfRenderer::class);
        $disk = (string) config('pdf.disk', config('filesystems.default'));

        try {
            if (SignedPdfArtifact::appliesTo($submission)) {
                $artifact = app(SignedPdfArtifact::class)->ensure($form, $submission, $renderer);

                return Storage::disk($artifact['disk'])->get($artifact['path']);
            }

            $existing = (string) ($submission->pdf_path ?? '');
            if ($existing === SubmissionPdfPathResolver::pathFor($form, $submission)
                && ! SubmissionPdfFreshness::isStale($submission, $disk, $existing)
                && Storage::disk($disk)->exists($existing)) {
                return Storage::disk($disk)->get($existing);
            }

            $bytes = $renderer->renderSubmission($form, $submission);
            app(SubmissionPdfCache::class)->store($form, $submission, $bytes);

            return $bytes;
        } catch (Throwable $exception) {
            report($exception);

            return null;
        }
    }

    /**
     * An ASCII file name: Fireberry URL-encodes anything else, so a Hebrew
     * name would show up on the card as %D7%A9….
     */
    public static function filename(string $starterKey, FormSubmission $submission): string
    {
        $slug = preg_replace('/[^a-z0-9]+/', '-', strtolower($starterKey)) ?: 'form';

        return sprintf('formy-%s-%s-%d.pdf', trim($slug, '-'), $submission->created_at?->format('Ymd') ?? now()->format('Ymd'), $submission->id);
    }
}
