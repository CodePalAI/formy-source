<?php

use App\Mail\Forms\SigningInvitationMail;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Service\Plans\PlanPolicy;
use App\Services\Signing\SigningFlowService;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;
use Tests\Support\RepoTemplates;

it('completes two independent Free quotation recipients without reusing answers or signatures', function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
        'formy.computed_fields' => true,
    ]);
    Mail::fake();
    Storage::fake('local');
    Http::preventStrayRequests();

    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);
    $template = RepoTemplates::record('price-quote-form-template');

    expect(PlanPolicy::tierForWorkspace($workspace))->toBe('free');

    // Keep the complete shipped structure: it carries no signature of the
    // business's own, so the customer's signature is the only one on the quote.
    $structure = $template['structure'];
    $fields = collect($structure['properties'])->keyBy('id');
    expect($fields->where('type', 'signature'))->toBeEmpty();
    $option = fn (string $fieldId, string $optionId) => collect($fields[$fieldId]['select']['options'])->firstWhere('id', $optionId)['name'];
    $customerField = 'pq-client-name';
    $totalField = 'pq-total';
    $completed = [];

    foreach ([
        ['name' => 'Trial Customer Alpha', 'email' => 'quote-alpha@example.test', 'type' => 'pq-client-type-business', 'amount' => 1200, 'total' => 1416],
        ['name' => 'Trial Customer Beta', 'email' => 'quote-beta@example.test', 'type' => 'pq-client-type-private', 'amount' => 2400, 'total' => 2400],
    ] as $index => $recipient) {
        $this->actingAsUser($owner);
        $form = $this->createForm($owner, $workspace, $structure);
        expect($form->properties)->toHaveCount(count($structure['properties']));

        $this->putJson(route('open.forms.signing-steps.update', $form->id), [
            'expected_revision' => $form->definition_revision,
            'signing_flow_enabled' => true,
            'steps' => [[
                'routing_order' => 1,
                'action' => 'sign',
                'assignment_mode' => 'fixed',
                'assigned_email' => $recipient['email'],
                'assigned_name' => $recipient['name'],
                'delivery_channel' => 'email',
                'require_identity_verification' => false,
            ]],
        ])->assertOk();
        $form->refresh();

        $this->postJson(route('forms.answer', $form->slug), [
            'pq-supplier' => $fields['pq-supplier']['prefill'],
            'pq-date' => '2026-10-01',
            'pq-client-type' => $option('pq-client-type', $recipient['type']),
            $customerField => $recipient['name'],
            'pq-client-email' => $recipient['email'],
            'pq-subject' => 'Synthetic design quotation',
            'pq-scope' => 'Synthetic design scope',
            'pq-amount' => $recipient['amount'],
            'pq-vat-rate' => $option('pq-vat-rate', 'pq-vat-rate-standard'),
            'pq-valid-until' => now()->addMonth()->toDateString(),
            'expected_form_revision' => $form->definition_revision,
        ])->assertSuccessful();

        $submission = $form->submissions()->firstOrFail();
        $participant = $submission->participants()->sole();
        $token = SigningFlowService::make()->issueTokenFor($participant);

        expect($submission->is_signed)->toBeFalse()
            ->and($submission->data[$totalField])->toEqual($recipient['total'])
            ->and($submission->routing_status)->toBe(FormSubmission::ROUTING_IN_PROGRESS)
            ->and($participant->signature)->toBeNull()
            ->and($participant->completed_at)->toBeNull()
            ->and($participant->email)->toBe($recipient['email'])
            ->and(PlanPolicy::signedSubmissionsUsed($workspace))->toBe($index + 1);

        Mail::assertQueued(SigningInvitationMail::class, fn ($mail) => $mail->hasTo($recipient['email'])
            && $mail->participant->id === $participant->id);

        $this->actingAsGuest();
        $this->getJson(route('signing.show', $token))
            ->assertOk()
            ->assertJsonPath('state', 'actionable')
            ->assertJsonPath('document.answers.'.$customerField, $recipient['name'])
            ->assertJsonPath('document.answers.pq-client-email', $recipient['email']);

        if ($index > 0) {
            expect($submission->id)->not->toBe($completed[0]['submission_id'])
                ->and($participant->id)->not->toBe($completed[0]['participant_id'])
                ->and($token)->not->toBe($completed[0]['token'])
                ->and(json_encode($submission->data))->not->toContain('Trial Customer Alpha');
        }

        $this->postJson(route('signing.submit', $token), [
            'decision' => FormSubmissionParticipant::DECISION_APPROVED,
        ])->assertStatus(422);

        $signature = 'typed:'.$recipient['name'];
        $this->postJson(route('signing.submit', $token), [
            'decision' => FormSubmissionParticipant::DECISION_APPROVED,
            'signature' => $signature,
            'consent' => ['accepted' => true, 'disclosure_version' => 'he-v1'],
        ])->assertOk();

        $participant->refresh();
        $submission->refresh();
        expect($participant->status)->toBe(FormSubmissionParticipant::STATUS_COMPLETED)
            ->and($participant->signature)->toBe($signature)
            ->and($participant->completed_at)->not->toBeNull()
            ->and($participant->meta['consent']['accepted'])->toBeTrue()
            ->and($participant->evidence_chain_tip)->not->toBeNull()
            ->and($submission->routing_status)->toBe(FormSubmission::ROUTING_COMPLETED)
            ->and($submission->routing_completed_at)->not->toBeNull()
            ->and(PlanPolicy::signedSubmissionsUsed($workspace))->toBe($index + 1);

        $completed[] = [
            'submission_id' => $submission->id,
            'participant_id' => $participant->id,
            'token' => $token,
            'data' => $submission->data,
            'signature' => $signature,
            'total' => $submission->data[$totalField],
        ];
    }

    expect($completed[0]['total'])->not->toBe($completed[1]['total']);
    foreach ($completed as $instance) {
        expect(FormSubmission::findOrFail($instance['submission_id'])->data)->toBe($instance['data'])
            ->and(FormSubmissionParticipant::findOrFail($instance['participant_id'])->signature)->toBe($instance['signature']);
    }
    expect(PlanPolicy::signedSubmissionsUsed($workspace))->toBe(2);
    Http::assertNothingSent();
});
