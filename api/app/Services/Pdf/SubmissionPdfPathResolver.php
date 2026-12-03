<?php

declare(strict_types=1);

namespace App\Services\Pdf;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use InvalidArgumentException;

/**
 * Formy PDF feature — canonical storage path resolver.
 *
 * Sits next to the upstream `App\Service\Storage\FileUploadPathService`
 * (which we deliberately do NOT modify — it's outside the patch
 * allowlist) and uses the same `forms/{formId}/submissions/...` prefix
 * so signed-URL infrastructure already in `FormSubmissionController`
 * continues to work unchanged. The rendered PDF lives at:
 *
 *   forms/{form_id}/submissions/{submission_id}/{filename}
 *
 * The filename is fixed (`config('pdf.filename')`, default `render.pdf`)
 * so the same submission always produces the same canonical artifact —
 * idempotent re-renders overwrite in place rather than accumulating.
 */
final class SubmissionPdfPathResolver
{
    public static function pathFor(Form $form, FormSubmission $submission): string
    {
        if ($form->id === null) {
            throw new InvalidArgumentException('Form must be persisted before resolving a PDF path.');
        }
        if ($submission->id === null) {
            throw new InvalidArgumentException('FormSubmission must be persisted before resolving a PDF path.');
        }

        $filename = self::sanitizePathSegment((string) config('pdf.filename', 'render.pdf'));

        return sprintf(
            'forms/%d/submissions/%d/%s',
            (int) $form->id,
            (int) $submission->id,
            $filename,
        );
    }

    /**
     * Where one stage of a routed document lives.
     *
     * Keyed by revision as well as routing order: when a document is sent
     * back for changes the whole chain re-runs against new text, and stage
     * two of the second round is a different document from stage two of the
     * first. Sharing a path would let one silently overwrite the other.
     */
    public static function stagePathFor(Form $form, FormSubmission $submission, int $revision, int $routingOrder): string
    {
        if ($form->id === null || $submission->id === null) {
            throw new InvalidArgumentException('Form and FormSubmission must be persisted before resolving a PDF path.');
        }

        return sprintf(
            'forms/%d/submissions/%d/stages/r%d-s%d.pdf',
            (int) $form->id,
            (int) $submission->id,
            $revision,
            $routingOrder,
        );
    }

    /**
     * Disallow path-traversal characters in the configured filename so a
     * misconfigured `FORMY_PDF_FILENAME` cannot escape the submission
     * directory. Path components are validated up-front; if the filename
     * contains anything beyond ASCII letters, digits, dot, underscore or
     * hyphen we fall back to the documented default.
     */
    private static function sanitizePathSegment(string $segment): string
    {
        if ($segment === '' || preg_match('/[^A-Za-z0-9._-]/', $segment) === 1) {
            return 'render.pdf';
        }

        return $segment;
    }
}
