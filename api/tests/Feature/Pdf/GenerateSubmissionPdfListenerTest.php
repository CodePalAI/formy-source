<?php

declare(strict_types=1);

/*
| Formy PDF feature — Phase 2 listener guard test.
|
| The `GenerateSubmissionPdfListener` is the entry point that decides
| whether a freshly-submitted form should incur the cost of rendering a
| PDF. It must short-circuit aggressively (zero job dispatches) when:
|   - the master config gate is off,
|   - the FormSubmitted event has no submission_id payload,
|   - the form has no per-channel toggle enabled.
|
| And it must dispatch the job when at least one channel is enabled.
*/

use App\Events\Forms\FormSubmitted;
use App\Jobs\Form\GenerateSubmissionPdfJob;
use App\Listeners\Formy\GenerateSubmissionPdfListener;
use App\Models\Forms\Form;
use Illuminate\Support\Facades\Bus;

beforeEach(function () {
    Bus::fake();
});

/**
 * Build a stub Form-like object the listener can read from. The
 * listener only touches `$event->form->id` and `$event->form->pdf_settings`,
 * so a minimal stdClass cast to Form via Mockery keeps the test fast.
 */
function makeFormSubmittedEvent(?array $pdfSettings, ?int $submissionId): FormSubmitted
{
    $form = Mockery::mock(Form::class)->makePartial();
    $form->id = 42;
    $form->pdf_settings = $pdfSettings;

    $data = [];
    if ($submissionId !== null) {
        $data['submission_id'] = $submissionId;
    }

    return new FormSubmitted($form, $data);
}

it('does nothing when the master config gate is off', function () {
    config(['pdf.enabled' => false]);

    $listener = new GenerateSubmissionPdfListener();
    $listener->handle(makeFormSubmittedEvent(['enabled' => true, 'attach_to_owner_email' => true], 7));

    Bus::assertNothingDispatched();
});

it('does nothing when no per-channel toggle is set', function () {
    config(['pdf.enabled' => true]);

    $listener = new GenerateSubmissionPdfListener();
    $listener->handle(makeFormSubmittedEvent(null, 7));
    $listener->handle(makeFormSubmittedEvent([], 7));
    $listener->handle(makeFormSubmittedEvent(['enabled' => true, 'attach_to_owner_email' => false], 7));

    Bus::assertNothingDispatched();
});

it('does nothing when the per-form master toggle is off', function () {
    config(['pdf.enabled' => true]);

    $listener = new GenerateSubmissionPdfListener();
    // Channels enabled but `pdf_settings.enabled` is false — must skip.
    $listener->handle(makeFormSubmittedEvent(['attach_to_owner_email' => true], 7));
    $listener->handle(makeFormSubmittedEvent(['enabled' => false, 'attach_to_owner_email' => true], 7));

    Bus::assertNothingDispatched();
});

it('does nothing when submission_id is missing from the event payload', function () {
    config(['pdf.enabled' => true]);

    $listener = new GenerateSubmissionPdfListener();
    $listener->handle(makeFormSubmittedEvent(['enabled' => true, 'attach_to_owner_email' => true], null));

    Bus::assertNothingDispatched();
});

it('dispatches the job when at least one channel is enabled', function () {
    config(['pdf.enabled' => true]);

    $listener = new GenerateSubmissionPdfListener();
    $listener->handle(makeFormSubmittedEvent(['enabled' => true, 'attach_to_owner_email' => true], 99));

    Bus::assertDispatched(GenerateSubmissionPdfJob::class, function ($job) {
        return $job->submissionId === 99;
    });
});

it('treats include_in_webhooks enum as a channel', function () {
    config(['pdf.enabled' => true]);

    $listener = new GenerateSubmissionPdfListener();
    $listener->handle(makeFormSubmittedEvent(['enabled' => true, 'include_in_webhooks' => 'url'], 17));

    Bus::assertDispatched(GenerateSubmissionPdfJob::class);
});
