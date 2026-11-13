<?php

use App\Jobs\Form\GenerateSubmissionPdfJob;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Services\Signing\SigningFlowService;
use Illuminate\Support\Facades\Queue;

/*
|--------------------------------------------------------------------------
| Keeping a routed document's PDF current
|--------------------------------------------------------------------------
|
| The stored artifact is written once, from `FormSubmitted` — which fires when
| the response lands, before anybody has signed it. For a document that then
| goes round a signing chain that copy is the version nobody approved.
|
| Nothing used to re-render it. `GenerateSubmissionPdfJob` was dispatched from
| that one event and no other, so the artifact stayed stale for the rest of the
| submission's life. The download route noticed (`SubmissionPdfFreshness` counts
| a participant signing) and re-rendered inline instead — booting headless
| Chromium inside the owner's own download request, on the API task, every
| single time they clicked.
|
*/

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
        'pdf.enabled' => true,
    ]);

    $this->owner = $this->actingAsUser($this->createProUser());
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->form = $this->createForm($this->owner, $this->workspace);
    $this->form->update([
        'signing_flow_enabled' => true,
        // Opted in to server-side PDFs, with one delivery channel on.
        'pdf_settings' => ['enabled' => true, 'attach_to_owner_email' => true],
    ]);

    FormSigningStep::factory()->forForm($this->form)->atOrder(1)
        ->create(['assigned_email' => 'manager@example.com']);
    FormSigningStep::factory()->forForm($this->form)->atOrder(2)
        ->create(['assigned_email' => 'director@example.com']);

    $this->submission = $this->form->submissions()->create([
        'data' => ['q' => 'the answer'],
        'status' => FormSubmission::STATUS_COMPLETED,
        'is_signed' => true,
    ]);

    $due = SigningFlowService::make()->initiate($this->submission, $this->form->fresh());
    $this->manager = $due[0];
    $this->managerToken = SigningFlowService::make()->issueTokenFor($this->manager);

    $this->actingAsGuest();
});

/** Approve as the participant holding `$token`. */
function approve(string $token): \Illuminate\Testing\TestResponse
{
    return test()->postJson(route('signing.submit', $token), [
        'decision' => 'approved',
        'signature' => 'data:image/png;base64,iVBORw0KGgo=',
        'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
    ]);
}

it('re-renders the PDF when a signature is recorded', function () {
    Queue::fake();

    approve($this->managerToken)->assertOk();

    Queue::assertPushed(
        GenerateSubmissionPdfJob::class,
        fn (GenerateSubmissionPdfJob $job) => $job->submissionId === $this->submission->id,
    );
});

it('re-renders again when the chain completes', function () {
    // The mid-chain render is not the last word: the final approval adds the
    // signature that makes the document take effect, and the certificate lists
    // every party. A single render at the end of the first step would ship a
    // document missing the director.
    Queue::fake();

    approve($this->managerToken)->assertOk();

    $director = $this->submission->participants()->where('routing_order', 2)->first();
    $minted = \App\Services\Signing\ParticipantTokenSigner::fromConfig()->mint(
        $director->id,
        $this->submission->id,
        $director->revision,
    );
    $director->update(['access_token_hash' => $minted['hash']]);

    approve($minted['token'])->assertOk()->assertJsonPath('flow_completed', true);

    Queue::assertPushed(GenerateSubmissionPdfJob::class, 2);
});

it('leaves a declined document alone in the same way', function () {
    // A refusal changes the record too — the certificate has to show it.
    Queue::fake();

    $this->postJson(route('signing.submit', $this->managerToken), [
        'decision' => 'declined',
        'comment' => 'not my building',
    ])->assertOk();

    Queue::assertPushed(GenerateSubmissionPdfJob::class);
});

it('does not render for a form that never opted in', function () {
    // The two-tier opt-in still governs: no settings, no artifact. Otherwise
    // every signed document on every workspace would start costing storage and
    // a Chromium render nobody asked for.
    $this->form->update(['pdf_settings' => []]);

    Queue::fake();

    approve($this->managerToken)->assertOk();

    Queue::assertNotPushed(GenerateSubmissionPdfJob::class);
});

it('does not render when the pipeline is switched off globally', function () {
    config(['pdf.enabled' => false]);

    Queue::fake();

    approve($this->managerToken)->assertOk();

    Queue::assertNotPushed(GenerateSubmissionPdfJob::class);
});
