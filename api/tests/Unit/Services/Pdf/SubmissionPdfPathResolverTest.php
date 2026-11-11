<?php

declare(strict_types=1);

/*
| Formy PDF feature — path resolver unit test.
|
| Verifies that the resolver produces a stable, sandboxed path layout
| under `forms/{formId}/submissions/{submissionId}/...` and that a
| misconfigured filename never escapes the submission directory.
*/

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Services\Pdf\SubmissionPdfPathResolver;

// `SubmissionPdfPathResolver::pathFor` reads `config('pdf.filename')`,
// so this test boots a minimal Laravel TestCase to expose the global
// container (the rest of `tests/Unit/` runs without it). No DB or HTTP
// is touched — the suite remains fast.
uses(\Tests\TestCase::class);

function pdfPathStubs(int $formId = 7, int $submissionId = 42): array
{
    $form = new Form();
    $form->id = $formId;

    $submission = new FormSubmission();
    $submission->id = $submissionId;
    $submission->form_id = $formId;

    return [$form, $submission];
}

it('produces the canonical submission pdf path', function () {
    config(['pdf.filename' => 'render.pdf']);
    [$form, $submission] = pdfPathStubs(7, 42);

    expect(SubmissionPdfPathResolver::pathFor($form, $submission))
        ->toBe('forms/7/submissions/42/render.pdf');
});

it('refuses to resolve a path before the form is persisted', function () {
    $form = new Form();
    $submission = new FormSubmission();
    $submission->id = 1;
    $submission->form_id = 1;

    SubmissionPdfPathResolver::pathFor($form, $submission);
})->throws(InvalidArgumentException::class);

it('refuses to resolve a path before the submission is persisted', function () {
    $form = new Form();
    $form->id = 1;
    $submission = new FormSubmission();
    $submission->form_id = 1;

    SubmissionPdfPathResolver::pathFor($form, $submission);
})->throws(InvalidArgumentException::class);

it('falls back to the safe default filename on dangerous configuration', function () {
    config(['pdf.filename' => '../../etc/passwd']);
    [$form, $submission] = pdfPathStubs();

    expect(SubmissionPdfPathResolver::pathFor($form, $submission))
        ->toBe('forms/7/submissions/42/render.pdf');
});

it('accepts a sane custom filename verbatim', function () {
    config(['pdf.filename' => 'submission_v2.pdf']);
    [$form, $submission] = pdfPathStubs();

    expect(SubmissionPdfPathResolver::pathFor($form, $submission))
        ->toBe('forms/7/submissions/42/submission_v2.pdf');
});
