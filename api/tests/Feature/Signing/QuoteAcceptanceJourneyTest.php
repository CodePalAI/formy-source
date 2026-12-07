<?php

use App\Jobs\Form\GenerateSubmissionPdfJob;
use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Mail\Forms\SigningInvitationMail;
use App\Service\Plans\PlanPolicy;
use App\Services\Pdf\SubmissionPdfRenderer;
use App\Services\Signing\SigningChainEvidence;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Tests\Support\RepoTemplates;

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
        'queue.default' => 'sync',
        'pdf.enabled' => true,
        'pdf.driver' => 'null',
        'pdf.disk' => 'local',
    ]);
    Mail::fake();
    // The completed round's signed copies render through their own job; the
    // download test below proves the route renders through its mock instead.
    Queue::fake([GenerateSubmissionPdfJob::class, \App\Jobs\Signing\DeliverSignedCopiesJob::class]);
    Storage::fake('local');
    Http::preventStrayRequests();

    $this->quoteOwner = $this->actingAsUser();
    $this->quoteWorkspace = $this->createUserWorkspace($this->quoteOwner);
    $template = RepoTemplates::record('price-quote-form-template');
    expect($template)->not->toBeNull();
    $this->quoteForm = $this->createForm($this->quoteOwner, $this->quoteWorkspace, [
        ...$template['structure'],
        'visibility' => 'public',
        'language' => 'he',
        'layout_rtl' => true,
        'pdf_settings' => ['enabled' => false, 'include_signature_certificate' => true],
    ]);
    $this->quoteFields = collect($this->quoteForm->properties)->keyBy('id');
    // The shipped quote carries no signature field and no signing round; the
    // owner adds the round, and may add a signature of their own.
    expect(collect($this->quoteForm->properties)->where('type', 'signature'))->toBeEmpty()
        ->and($this->quoteForm->signingSteps()->count())->toBe(0);
});

function quoteAcceptanceStep(string $field): array
{
    return [
        'expected_revision' => test()->quoteForm->definition_revision,
        'signing_flow_enabled' => true,
        'steps' => [[
            'action' => FormSigningStep::ACTION_SIGN,
            'assignment_mode' => FormSigningStep::ASSIGNMENT_FROM_FIELD,
            'assigned_field_id' => $field,
            'label' => 'Customer acceptance',
            'delivery_channel' => FormSigningStep::CHANNEL_EMAIL,
            'require_identity_verification' => false,
            'can_request_changes' => true,
            'expires_after_hours' => 48,
        ]],
    ];
}

function quoteAcceptanceOption(string $fieldId, string $optionId): string
{
    $option = collect(test()->quoteFields[$fieldId]['select']['options'])->firstWhere('id', $optionId);
    expect($option)->not->toBeNull();

    return $option['name'];
}

function quoteAcceptanceSignature(int $size): string
{
    $image = UploadedFile::fake()->image('synthetic-quote-signature.png', $size, $size);

    return 'data:image/png;base64,'.base64_encode(file_get_contents($image->getRealPath()));
}

it('requires the customer email field rather than the templates free-text customer name', function () {
    $this->putJson(
        route('open.forms.signing-steps.update', $this->quoteForm->id),
        quoteAcceptanceStep($this->quoteFields['pq-client-name']['id'])
    )
        ->assertUnprocessable()
        ->assertJsonValidationErrors('steps.0.assigned_field_id');

    expect($this->quoteForm->signingSteps()->count())->toBe(0);
});

it('keeps two customer decisions and download routes separate with a business signature = :dataset', function (bool $businessSigns) {
    $properties = $this->quoteForm->properties;
    if ($businessSigns) {
        $properties[] = ['id' => 'quote-business-signature', 'name' => 'Business signature', 'type' => 'signature', 'required' => true];
        $this->quoteForm->update(['properties' => $properties]);
    }
    $this->putJson(
        route('open.forms.signing-steps.update', $this->quoteForm->id),
        quoteAcceptanceStep('pq-client-email')
    )->assertOk();
    $this->quoteForm->refresh();

    expect(PlanPolicy::tierForWorkspace($this->quoteWorkspace))->toBe('free')
        ->and(PlanPolicy::signedSubmissionsAllowance($this->quoteWorkspace))->toBe(5);

    $this->actingAsGuest();
    $completed = [];
    foreach ([
        ['Quote A', 'Customer A', 'quote-a@example.test', 'First synthetic service', 'pq-client-type-business', 200, 36, 236, now()->addMonth()->toDateString()],
        ['Quote B', 'Customer B', 'quote-b@example.test', 'Second synthetic service', 'pq-client-type-private', 708, 108, 708, now()->addMonths(2)->toDateString()],
    ] as $index => [$reference, $customer, $email, $description, $clientType, $amount, $vat, $total, $validUntil]) {
        $values = [
            'pq-supplier' => $this->quoteFields['pq-supplier']['prefill'],
            'pq-number' => $reference,
            'pq-date' => '2026-09-05',
            'pq-valid-until' => $validUntil,
            'pq-client-type' => quoteAcceptanceOption('pq-client-type', $clientType),
            'pq-client-name' => $customer,
            'pq-subject' => $description,
            'pq-scope' => 'Synthetic scope for '.$reference,
            'pq-amount' => $amount,
            'pq-vat-rate' => quoteAcceptanceOption('pq-vat-rate', 'pq-vat-rate-standard'),
            'pq-payment' => quoteAcceptanceOption('pq-payment', 'pq-payment-deposit'),
            'pq-terms' => 'Synthetic terms for '.$reference,
        ];
        $answers = $values + ['pq-client-email' => $email];
        if ($businessSigns) {
            $answers['quote-business-signature'] = quoteAcceptanceSignature(3 + $index);
            $answers['signature_consent'] = ['accepted' => true, 'disclosure_version' => 'he-v1'];
        }
        $this->postJson(route('forms.answer', $this->quoteForm->slug), $answers + ['expected_form_revision' => $this->quoteForm->definition_revision])->assertSuccessful();
        $submission = $this->quoteForm->submissions()->latest('id')->firstOrFail();
        $participant = $submission->participants()->sole();
        $snapshot = $participant->snapshot;
        $this->assertGuest('api');
        expect($participant->email)->toBe($email)
            ->and($participant->email)->not->toBe($this->quoteOwner->email)
            ->and($participant->signature)->toBeNull()
            ->and($participant->decision)->toBeNull()
            ->and($participant->completed_at)->toBeNull()
            ->and($submission->is_signed)->toBe($businessSigns)
            ->and($submission->routing_status)->toBe(FormSubmission::ROUTING_IN_PROGRESS)
            ->and(PlanPolicy::signedSubmissionsUsed($this->quoteWorkspace))->toBe($index + 1);

        $invitation = Mail::queued(
            SigningInvitationMail::class,
            fn ($mail) => $mail->participant->id === $participant->id
        )->sole();
        expect($invitation->hasTo($email))->toBeTrue();
        $token = basename(parse_url($invitation->signingUrl, PHP_URL_PATH));
        $document = $this->getJson(route('signing.show', $token))->assertOk()->json('document');
        foreach ($values as $id => $value) {
            expect($document['answers'][$id])->toEqual($value);
        }
        expect($document['answers']['pq-vat'])->toEqual($vat)
            ->and($document['answers']['pq-total'])->toEqual($total);
        if ($index === 1) {
            expect(json_encode($document))->not->toContain('Customer A', 'quote-a@example.test', 'First synthetic service');
        }

        $this->postJson(route('signing.submit', $token), ['decision' => 'approved'])
            ->assertUnprocessable();
        $signature = quoteAcceptanceSignature(7 + $index);
        $this->postJson(route('signing.submit', $token), [
            'decision' => 'approved',
            'signature' => $signature,
            'consent' => ['accepted' => true, 'disclosure_version' => 'he-v1'],
            // A customer decision must never write quote terms from extra request data.
            'pq-total' => 1,
            'data' => ['pq-total' => 1, 'pq-amount' => 1],
        ])->assertOk()->assertJsonPath('flow_completed', true);
        Queue::assertPushed(
            GenerateSubmissionPdfJob::class,
            fn (GenerateSubmissionPdfJob $job) => $job->submissionId === $submission->id
        );

        $participant->refresh();
        $submission->refresh();
        expect($participant->status)->toBe(FormSubmissionParticipant::STATUS_COMPLETED)
            ->and($participant->decision)->toBe(FormSubmissionParticipant::DECISION_APPROVED)
            ->and($participant->signature)->toBe($signature)
            ->and($participant->completed_at)->not->toBeNull()
            ->and($participant->snapshot)->toBe($snapshot)
            ->and($submission->data['pq-total'])->toEqual($total)
            ->and($submission->data['pq-vat'])->toEqual($vat)
            ->and($submission->data['pq-amount'])->toEqual($amount)
            ->and($submission->routing_status)->toBe(FormSubmission::ROUTING_COMPLETED)
            ->and(SigningChainEvidence::verify($submission)['intact'])->toBeTrue()
            ->and(PlanPolicy::signedSubmissionsUsed($this->quoteWorkspace))->toBe($index + 1);
        $this->postJson(route('signing.submit', $token), ['decision' => 'declined'])->assertConflict();
        $completed[] = ['submission' => $submission, 'participant' => $participant, 'data' => $submission->data];
    }

    expect($completed[0]['submission']->fresh()->data)->toBe($completed[0]['data'])
        ->and($completed[0]['participant']->fresh()->signature)->toBe($completed[0]['participant']->signature)
        ->and($completed[0]['participant']->signature)->not->toBe($completed[1]['participant']->signature);

    // Download routing only: actual PDF/certificate contents require the isolated engine trial.
    $renderer = Mockery::mock(SubmissionPdfRenderer::class);
    foreach ($completed as $record) {
        $submission = $record['submission'];
        $renderer->shouldReceive('renderSubmission')->once()
            ->withArgs(fn (Form $form, FormSubmission $actual) => $form->is($this->quoteForm) && $actual->is($submission))
            ->andReturn("%PDF-1.4\nsynthetic-route-".$submission->public_id."\n%%EOF");
    }
    app()->instance(SubmissionPdfRenderer::class, $renderer);
    $this->actingAsUser($this->quoteOwner);
    $urls = [];
    foreach ($completed as $record) {
        $submission = $record['submission'];
        $url = $this->getJson(route('open.forms.submissions.pdf-link', [
            'form' => $this->quoteForm->id, 'submission_id' => $submission->id,
        ]))->assertOk()->json('url');
        $urls[] = $url;
        $this->get($url)->assertOk()->assertHeader('Content-Type', 'application/pdf')
            ->assertStreamedContent("%PDF-1.4\nsynthetic-route-".$submission->public_id."\n%%EOF");
    }
    expect($urls[0])->not->toBe($urls[1])
        ->and($completed[0]['submission']->fresh()->pdf_path)->not->toBe($completed[1]['submission']->fresh()->pdf_path);
})->with([
    'none, as shipped' => false,
    'added by the owner' => true,
]);
