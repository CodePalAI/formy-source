<?php

declare(strict_types=1);

/*
| Formy PDF feature — the thank-you page's download button, end to end.
|
| The button shows only when the answer carries `pdf_url`, and the URL names
| the stored response. A standard form (no editable or partial submissions,
| no protected signing, no document template) used to hand its response to
| the queue, so the answer never carried the link and the editor's
| "show on the thank-you page" setting did nothing. A form that offers the
| link is now stored in the request. The PDF render, notifications and
| integrations stay queued, and a tap that comes before the queued render
| gets a PDF rendered on demand.
*/

use App\Jobs\Form\StoreFormSubmissionJob;
use App\Listeners\Formy\GenerateSubmissionPdfListener;
use App\Listeners\Forms\NotifyFormSubmission;
use App\Services\Pdf\SubmissionPdfRenderer;
use Illuminate\Events\CallQueuedListener;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;

beforeEach(function () {
    config([
        'pdf.enabled' => true,
        'pdf.thank_you_url_ttl_seconds' => 600,
    ]);
    Queue::fake();
    Storage::fake(config('pdf.disk', config('filesystems.default')));
});

it('stores a standard form response in the request and answers with its PDF link', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'pdf_settings' => ['enabled' => true, 'show_on_thank_you' => true],
    ]);

    $response = $this->postJson(route('forms.answer', $form->slug), $this->generateFormSubmissionData($form))
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'processing_status' => 'saved',
            'pdf_expires_in' => 600,
        ]);

    $submission = $form->submissions()->sole();
    $pdfUrl = $response->json('pdf_url');
    expect($pdfUrl)->toBeString()
        ->toContain('signature=')
        ->and(strtok($pdfUrl, '?'))->toBe(route('open.forms.submissions.pdf', [
            'form' => $form->id,
            'submission' => $submission->id,
        ]));

    // Only the store ran in the request.
    Queue::assertNotPushed(StoreFormSubmissionJob::class);
    Queue::assertPushed(CallQueuedListener::class, fn (CallQueuedListener $job) => $job->class === GenerateSubmissionPdfListener::class);
    Queue::assertPushed(CallQueuedListener::class, fn (CallQueuedListener $job) => $job->class === NotifyFormSubmission::class);

    // The queued render has not run: the tap gets one rendered on demand.
    $this->mock(SubmissionPdfRenderer::class, function ($mock) {
        $mock->shouldReceive('renderSubmission')->once()->andReturn("%PDF-1.4\nthank-you\n%%EOF");
    });
    $download = $this->get($pdfUrl)->assertOk();
    expect($download->headers->get('content-type'))->toContain('application/pdf');
});

it('still queues the response when the thank-you page offers no PDF', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'pdf_settings' => ['enabled' => true, 'show_on_thank_you' => false],
    ]);

    $this->postJson(route('forms.answer', $form->slug), $this->generateFormSubmissionData($form))
        ->assertSuccessful()
        ->assertJson(['type' => 'success', 'processing_status' => 'accepted'])
        ->assertJsonMissingPath('pdf_url');

    Queue::assertPushed(StoreFormSubmissionJob::class);
    expect($form->submissions()->count())->toBe(0);
});
