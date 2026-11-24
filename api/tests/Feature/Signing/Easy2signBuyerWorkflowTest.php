<?php

use App\Events\Forms\FormSubmitted;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Mail\Forms\SigningInvitationMail;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Service\Plans\PlanPolicy;
use App\Services\Signing\SigningFlowService;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Tests\Support\RepoTemplates;

it('requires independent customer completion for each fresh catalog quotation with a business signature = :dataset', function (bool $businessSigns) {
    config(['feature-flags.enabled' => true, 'formy.pricing_enabled' => true, 'formy.computed_fields' => true]);
    Mail::fake();
    Storage::fake('local');
    Http::preventStrayRequests();
    Event::fake([FormSubmitted::class]);

    $owner = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($owner);
    $template = RepoTemplates::record('price-quote-form-template');
    $properties = $template['structure']['properties'];
    expect(collect($properties)->where('type', 'signature'))->toBeEmpty();
    $businessSignatureId = 'quote-business-signature';
    if ($businessSigns) {
        $properties[] = ['id' => $businessSignatureId, 'name' => 'Business signature', 'type' => 'signature', 'required' => true];
    }
    $form = $this->createForm($owner, $workspace, ['properties' => $properties] + $template['structure']);
    $fields = collect($form->properties)->keyBy('id');
    $option = fn (string $fieldId, string $optionId) => collect($fields[$fieldId]['select']['options'])->firstWhere('id', $optionId)['name'];
    $signature = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

    expect($form->signingSteps()->count())->toBe(0);
    $form->update(['signing_flow_enabled' => true]);
    $step = FormSigningStep::factory()->forForm($form)->atOrder(1)->create([
        'action' => FormSigningStep::ACTION_SIGN,
        'assigned_email' => 'quotation-one@example.test',
        'assigned_name' => 'Synthetic Customer One',
    ]);

    $this->actingAsGuest();
    $previous = null;
    foreach ([
        ['Synthetic Customer One', 'quotation-one@example.test', 'pq-client-type-business', 1200, 1416],
        ['Synthetic Customer Two', 'quotation-two@example.test', 'pq-client-type-private', 2400, 2400],
    ] as $index => [$name, $email, $clientType, $amount, $total]) {
        $step->update(['assigned_email' => $email, 'assigned_name' => $name]);
        $answers = [
            'pq-supplier' => $fields['pq-supplier']['prefill'],
            'pq-date' => '2026-09-05',
            'pq-client-type' => $option('pq-client-type', $clientType),
            'pq-client-name' => $name,
            'pq-client-email' => $email,
            'pq-subject' => 'Synthetic quotation '.($index + 1),
            'pq-scope' => 'Synthetic scope '.($index + 1),
            'pq-amount' => $amount,
            'pq-vat-rate' => $option('pq-vat-rate', 'pq-vat-rate-standard'),
            'pq-valid-until' => now()->addMonth()->toDateString(),
        ];
        if ($businessSigns) {
            $answers[$businessSignatureId] = $signature;
            $answers['signature_consent'] = ['accepted' => true, 'disclosure_version' => 'v1'];
        }
        $job = new StoreFormSubmissionJob($form->fresh(), $answers);
        $job->handle();
        $submission = FormSubmission::findOrFail($job->getSubmissionId());
        $participant = $submission->participants()->sole();
        $token = SigningFlowService::make()->issueTokenFor($participant);

        // Whatever the business did, the customer has not acted yet.
        expect($submission->is_signed)->toBe($businessSigns)
            ->and($submission->routing_status)->toBe(FormSubmission::ROUTING_IN_PROGRESS)
            ->and($participant->email)->toBe($email)
            ->and($participant->status)->not->toBe(FormSubmissionParticipant::STATUS_COMPLETED)
            ->and($participant->completed_at)->toBeNull()
            ->and($participant->signature)->toBeNull()
            ->and($participant->decision)->toBeNull()
            ->and($submission->data['pq-total'])->toEqual($total)
            ->and(PlanPolicy::signedSubmissionsUsed($workspace))->toBe($index + 1);

        Mail::assertQueued(SigningInvitationMail::class, fn ($mail) => $mail->hasTo($email)
            && $mail->participant->id === $participant->id);
        $view = $this->getJson(route('signing.show', $token))
            ->assertOk()
            ->assertJsonPath('state', 'actionable')
            ->assertJsonPath('document.answers.pq-client-name', $name);
        expect($view->json('document.answers.pq-total'))->toEqual($total);

        if ($previous !== null) {
            expect($submission->id)->not->toBe($previous->id)
                ->and($previous->fresh()->data['pq-client-name'])->toBe('Synthetic Customer One')
                ->and($previous->fresh()->data['pq-total'])->toEqual(1416)
                ->and($previous->fresh()->routing_status)->toBe(FormSubmission::ROUTING_COMPLETED);
            if ($businessSigns) {
                expect($submission->data[$businessSignatureId])->not->toBe($previous->data[$businessSignatureId]);
            }
        }

        $this->postJson(route('signing.submit', $token), [
            'decision' => FormSubmissionParticipant::DECISION_APPROVED,
            'signature' => $signature,
            'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
        ])->assertOk();

        expect($participant->fresh()->status)->toBe(FormSubmissionParticipant::STATUS_COMPLETED)
            ->and($participant->fresh()->completed_at)->not->toBeNull()
            ->and($participant->fresh()->signature)->not->toBeNull()
            ->and($submission->fresh()->routing_status)->toBe(FormSubmission::ROUTING_COMPLETED)
            ->and(PlanPolicy::signedSubmissionsUsed($workspace))->toBe($index + 1);
        $previous = $submission->fresh();
    }
})->with([
    'none, as shipped' => false,
    'added by the owner' => true,
]);
