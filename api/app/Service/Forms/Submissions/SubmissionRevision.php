<?php

namespace App\Service\Forms\Submissions;

use App\Exceptions\SubmissionRevisionException;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Service\Forms\FormRevision;
use Illuminate\Http\Request;

final class SubmissionRevision
{
    public const MAX = FormRevision::MAX;
    public const MAX_SELECTION = 500;

    public static function parse(mixed $value): int
    {
        if ((!is_int($value) && !is_string($value))
            || !preg_match('/\A[1-9][0-9]*\z/', (string) $value)
            || strlen((string) $value) > 16 || (int) $value > self::MAX) {
            throw new SubmissionRevisionException('submission_revision_invalid', 422);
        }

        return (int) $value;
    }

    /** Authorize the object before parsing; compare again under its row lock. */
    public static function fromOwnerRequest(Request $request, Form $form, FormSubmission $submission): int
    {
        if ((int) $submission->form_id !== (int) $form->id) {
            throw new SubmissionRevisionException('submission_revision_invalid', 422);
        }

        return self::fromRequest($request, 'submission-'.$form->id.'-'.$submission->id);
    }

    public static function fromPublicRequest(Request $request, Form $form, FormSubmission $submission): int
    {
        if ((int) $submission->form_id !== (int) $form->id || !$submission->public_id) {
            throw new SubmissionRevisionException('submission_revision_invalid', 422);
        }

        return self::fromRequest($request, 'response-'.$submission->public_id);
    }

    private static function fromRequest(Request $request, string $identity): int
    {
        $present = $request->exists('expected_submission_revision');
        $header = $request->header('If-Match');
        if (!$present && $header === null) {
            throw new SubmissionRevisionException('submission_revision_required', 428);
        }
        $expected = $present ? self::parse($request->input('expected_submission_revision')) : null;
        if ($header !== null) {
            if (!preg_match('/\A"'.preg_quote($identity, '/').'-v([1-9][0-9]*)"\z/', $header, $match)) {
                throw new SubmissionRevisionException('submission_revision_invalid', 422);
            }
            $fromHeader = self::parse($match[1]);
            if ($expected !== null && $expected !== $fromHeader) {
                throw new SubmissionRevisionException('submission_revision_invalid', 422);
            }
            $expected = $fromHeader;
        }

        return $expected;
    }

    public static function formFromRequest(Request $request): int
    {
        if (!$request->exists('expected_form_revision')) {
            throw new \App\Exceptions\FormRevisionException('form_revision_required', 428);
        }

        return FormRevision::parse($request->input('expected_form_revision'));
    }

    public static function check(FormSubmission $locked, int $expected): void
    {
        if (self::parse($locked->submission_revision) !== self::parse($expected)) {
            throw new SubmissionRevisionException('submission_revision_conflict', 412);
        }
    }

    public static function next(mixed $current): int
    {
        $revision = self::parse($current);
        if ($revision === self::MAX) {
            throw new SubmissionRevisionException('submission_revision_exhausted', 409);
        }

        return $revision + 1;
    }

    public static function ownerEtag(FormSubmission $submission): string
    {
        return '"submission-'.$submission->form_id.'-'.$submission->id.'-v'.self::parse($submission->submission_revision).'"';
    }

    public static function ownerMetadata(Form $form, FormSubmission $submission): array
    {
        if ((int) $submission->form_id !== (int) $form->id) {
            throw new SubmissionRevisionException('submission_revision_invalid', 422);
        }

        return [
            'id' => (int) $submission->id,
            'form_id' => (int) $form->id,
            'form_revision' => FormRevision::parse($form->definition_revision),
            'submission_revision' => self::parse($submission->submission_revision),
            'etag' => self::ownerEtag($submission),
        ];
    }

    public static function publicEtag(FormSubmission $submission, ?int $revision = null): string
    {
        if (!$submission->public_id) {
            throw new SubmissionRevisionException('submission_revision_invalid', 422);
        }

        return '"response-'.$submission->public_id.'-v'.self::parse($revision ?? $submission->submission_revision).'"';
    }

    /** @return array<int, int> */
    public static function selection(Request $request): array
    {
        if (!$request->exists('expected_submission_revisions')) {
            throw new SubmissionRevisionException('submission_revision_required', 428);
        }
        $items = $request->input('expected_submission_revisions');
        if (!is_array($items) || $items === [] || count($items) > self::MAX_SELECTION) {
            throw new SubmissionRevisionException('submission_revision_invalid', 422);
        }
        $result = [];
        foreach ($items as $id => $revision) {
            $id = self::parse($id);
            if (array_key_exists($id, $result)) {
                throw new SubmissionRevisionException('submission_revision_invalid', 422);
            }
            $result[$id] = self::parse($revision);
        }
        ksort($result, SORT_NUMERIC);

        return $result;
    }
}
