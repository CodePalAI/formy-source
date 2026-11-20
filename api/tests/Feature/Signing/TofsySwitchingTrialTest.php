<?php

use App\Mail\Forms\SigningInvitationMail;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Service\Plans\PlanPolicy;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;

beforeEach(function () {
    config(['feature-flags.enabled' => true, 'formy.pricing_enabled' => true]);
    Http::preventStrayRequests();
    Mail::fake();
    Storage::fake('local');
});

it('completes two independent work confirmations only after the downstream recipients sign', function (string $tier) {
    $owner = $tier === 'free' ? $this->createUser() : $this->createUserOnTier($tier);
    $workspace = $this->createUserWorkspace($owner);
    // A small work-confirmation form exercises the server journey. The separate
    // frontend contract pins the actual catalog template and signup destination.
    $form = $this->createForm($owner, $workspace, [
        'use_captcha' => false,
        'properties' => [
            ['id' => 'client', 'type' => 'text', 'name' => 'Client', 'required' => true],
            ['id' => 'work', 'type' => 'text', 'name' => 'Work completed', 'required' => true],
            ['id' => 'signature', 'type' => 'signature', 'name' => 'Client signature', 'required' => true],
        ],
    ]);
    $originalProperties = $form->properties;
    $completed = [];

    foreach ([1, 2] as $instance) {
        $this->actingAsUser($owner);
        $form->refresh();
        $recipient = "reviewer-{$instance}@example.test";
        $this->putJson(route('open.forms.signing-steps.update', $form->id), [
            'expected_revision' => $form->definition_revision,
            'signing_flow_enabled' => true,
            'steps' => [[
                'routing_order' => 1,
                'action' => FormSigningStep::ACTION_SIGN,
                'assignment_mode' => FormSigningStep::ASSIGNMENT_FIXED,
                'assigned_email' => $recipient,
                'assigned_name' => "Reviewer {$instance}",
                'require_identity_verification' => false,
            ]],
        ])->assertOk();
        $form->refresh();

        $this->actingAsGuest();
        $this->postJson(route('forms.answer', $form->slug), [
            'client' => "Synthetic client {$instance}",
            'work' => "Synthetic work {$instance}",
            'signature' => 'data:image/png;base64,' . base64_encode("client-signature-{$instance}"),
            'signature_consent' => ['accepted' => true, 'disclosure_version' => 'he-v1'],
            'expected_form_revision' => $form->definition_revision,
        ])->assertSuccessful();

        $submission = $form->submissions()->latest('id')->firstOrFail();
        $participant = $submission->participants()->where('routing_order', 1)->firstOrFail();
        expect($submission->is_signed)->toBeTrue()
            ->and($submission->routing_status)->toBe(FormSubmission::ROUTING_IN_PROGRESS)
            ->and($submission->routing_completed_at)->toBeNull()
            ->and($participant->email)->toBe($recipient)
            ->and($participant->signature)->toBeNull()
            ->and($participant->completed_at)->toBeNull()
            ->and(PlanPolicy::signedSubmissionsUsed($workspace))->toBe($instance);

        $token = null;
        Mail::assertQueued(SigningInvitationMail::class, function ($mail) use ($participant, $recipient, &$token) {
            if ($mail->participant->id !== $participant->id || !$mail->hasTo($recipient)) {
                return false;
            }
            $token = basename(parse_url($mail->signingUrl, PHP_URL_PATH));

            return true;
        });
        expect($token)->toBeString()->not->toBeEmpty();
        $this->getJson(route('signing.show', $token))
            ->assertOk()
            ->assertJsonPath('state', 'actionable')
            ->assertJsonPath('document.answers.client', "Synthetic client {$instance}")
            ->assertJsonPath('document.answers.work', "Synthetic work {$instance}");

        $this->postJson(route('signing.submit', $token), [
            'decision' => FormSubmissionParticipant::DECISION_APPROVED,
        ])->assertStatus(422);
        expect($submission->fresh()->routing_status)->toBe(FormSubmission::ROUTING_IN_PROGRESS);

        $this->postJson(route('signing.submit', $token), [
            'decision' => FormSubmissionParticipant::DECISION_APPROVED,
            'signature' => 'data:image/png;base64,' . base64_encode("reviewer-signature-{$instance}"),
            'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
        ])->assertOk();

        $participant->refresh();
        $submission->refresh();
        expect($participant->status)->toBe(FormSubmissionParticipant::STATUS_COMPLETED)
            ->and($participant->signature)->not->toBeEmpty()
            ->and($participant->completed_at)->not->toBeNull()
            ->and($submission->routing_status)->toBe(FormSubmission::ROUTING_COMPLETED)
            ->and($submission->routing_completed_at)->not->toBeNull()
            ->and(PlanPolicy::signedSubmissionsUsed($workspace))->toBe($instance)
            ->and($form->fresh()->properties)->toBe($originalProperties);

        $completed[] = [$submission, $participant];
    }

    expect($form->submissions()->count())->toBe(2)
        ->and($completed[0][0]->id)->not->toBe($completed[1][0]->id)
        ->and($completed[0][1]->id)->not->toBe($completed[1][1]->id)
        ->and($completed[0][1]->signature)->not->toBe($completed[1][1]->signature)
        ->and($completed[0][0]->fresh()->data['client'])->toBe('Synthetic client 1')
        ->and($completed[1][0]->fresh()->data['client'])->toBe('Synthetic client 2')
        ->and($completed[0][1]->fresh()->signature)->toBe($completed[0][1]->signature)
        ->and($completed[0][0]->data['signature'])->not->toBe($completed[1][0]->data['signature']);
})->with(['free', 'lite']);

it('keeps the advertised Free and Lite stage budgets separate from document usage', function (string $tier, int $limit) {
    $owner = $tier === 'free' ? $this->createUser() : $this->createUserOnTier($tier);
    $this->actingAsUser($owner);
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace);
    $steps = collect(range(1, $limit + 1))->map(fn ($index) => [
        'routing_order' => $index,
        'action' => FormSigningStep::ACTION_SIGN,
        'assignment_mode' => FormSigningStep::ASSIGNMENT_FIXED,
        'assigned_email' => "participant-{$index}@example.test",
    ])->all();

    $this->putJson(route('open.forms.signing-steps.update', $form->id), [
        'expected_revision' => $form->definition_revision,
        'signing_flow_enabled' => true,
        'steps' => array_slice($steps, 0, $limit),
    ])->assertOk();
    $form->refresh();
    $this->putJson(route('open.forms.signing-steps.update', $form->id), [
        'expected_revision' => $form->definition_revision,
        'signing_flow_enabled' => true,
        'steps' => $steps,
    ])->assertStatus(403);

    expect(PlanPolicy::signedSubmissionsUsed($workspace))->toBe(0)
        ->and(PlanPolicy::feature($tier, 'bulk_send'))->toBe($tier === 'lite')
        ->and(PlanPolicy::feature($tier, 'file_upload'))->toBe($tier === 'lite');
})->with([['free', 3], ['lite', 5]]);
