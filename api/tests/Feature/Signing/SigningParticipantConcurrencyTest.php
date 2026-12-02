<?php

use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Services\Signature\SignerIdentityVerifier;
use App\Services\Signing\SigningFlowService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;

beforeEach(function () {
    config(['feature-flags.enabled' => true, 'formy.pricing_enabled' => true]);
    Mail::fake();
    $this->owner = $this->actingAsUser($this->createProUser());
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->form = $this->createForm($this->owner, $this->workspace, ['signing_flow_enabled' => true]);
    FormSigningStep::factory()->forForm($this->form)->atOrder(1)->create([
        'action' => FormSigningStep::ACTION_SIGN,
        'assigned_email' => 'alice@example.test',
        'require_identity_verification' => false,
    ]);
    $this->submission = $this->form->submissions()->create([
        'data' => ['q' => 'Agreed terms'], 'status' => FormSubmission::STATUS_COMPLETED,
    ]);
    $this->participant = SigningFlowService::make()->initiate($this->submission, $this->form->fresh())[0];
    $this->token = SigningFlowService::make()->issueTokenFor($this->participant);
    $this->form->refresh();
    $this->actingAsGuest();
});

function duringSubmissionRead(FormSubmission $submission, int $read, Closure $interleave, Closure $request): void
{
    $dispatcher = FormSubmission::getEventDispatcher();
    FormSubmission::setEventDispatcher(clone $dispatcher);
    $reads = 0;
    FormSubmission::retrieved(function (FormSubmission $row) use ($submission, $read, $interleave, &$reads) {
        if ($row->id === $submission->id && ++$reads === $read) {
            $interleave();
        }
    });
    try {
        $request();
        expect($reads)->toBeGreaterThanOrEqual($read);
    } finally {
        FormSubmission::setEventDispatcher($dispatcher);
    }
}

it('rejects a decision authorized before reassignment even when status returns to the same value', function () {
    $participant = $this->participant;
    duringSubmissionRead($this->submission, 2, function () use ($participant) {
        DB::table('form_submission_participants')->where('id', $participant->id)->update([
            'email' => 'bob@example.test',
            'access_token_hash' => hash('sha256', 'replacement-token'),
            'status' => $participant->status,
        ]);
    }, function () {
        $this->postJson(route('signing.submit', $this->token), [
            'decision' => 'approved', 'signature' => 'typed:Alice',
            'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
        ])->assertConflict()->assertJsonPath('state', 'invalid');
    });
    expect($participant->fresh()->email)->toBe('bob@example.test')
        ->and($participant->fresh()->decision)->toBeNull()
        ->and($participant->fresh()->signature)->toBeNull();
});

it('rechecks required verification under the decision lock', function () {
    $this->participant->update(['meta' => array_merge($this->participant->meta, [
        'requires_identity_verification' => true,
        'identity_verified_at' => now()->toIso8601String(),
    ])]);
    $participant = $this->participant;
    duringSubmissionRead($this->submission, 2, function () use ($participant) {
        $meta = $participant->meta;
        unset($meta['identity_verified_at']);
        DB::table('form_submission_participants')->where('id', $participant->id)->update(['meta' => json_encode($meta)]);
    }, function () {
        $this->postJson(route('signing.submit', $this->token), [
            'decision' => 'approved', 'signature' => 'typed:Alice',
            'consent' => ['accepted' => true, 'disclosure_version' => 'v1'],
        ])->assertConflict()->assertJsonPath('participant.identity_verified', false);
    });
    expect($participant->fresh()->decision)->toBeNull();
});

it('does not attach an old recipients code confirmation to their replacement', function () {
    $participant = $this->participant;
    $this->mock(SignerIdentityVerifier::class, function ($mock) use ($participant) {
        $mock->shouldReceive('confirmCode')->once()->withArgs(
            fn ($form, $email, $code) => $form->id === $this->form->id
                && $email === 'alice@example.test' && $code === '123456'
        )->andReturnUsing(function () use ($participant) {
            DB::table('form_submission_participants')->where('id', $participant->id)->update([
                'email' => 'bob@example.test',
                'access_token_hash' => hash('sha256', 'replacement-token'),
            ]);

            return ['channel' => 'email'];
        });
    });
    $this->postJson(route('signing.verify.confirm', $this->token), ['code' => '123456'])
        ->assertConflict()->assertJsonPath('state', 'invalid');
    expect($participant->fresh()->meta)->not->toHaveKey('identity_verified_at');
});

it('rechecks a recorded decision before reassigning a recipient', function () {
    $this->actingAs($this->owner, 'api');
    $participant = $this->participant;
    duringSubmissionRead($this->submission, 1, function () use ($participant) {
        DB::table('form_submission_participants')->where('id', $participant->id)->update([
            'status' => FormSubmissionParticipant::STATUS_COMPLETED,
            'decision' => FormSubmissionParticipant::DECISION_APPROVED,
            'signature' => 'typed:Alice',
        ]);
    }, function () {
        $this->postJson(route('open.forms.signing-flow.reassign', [
            $this->form->id, $this->submission->id, $this->participant->id,
        ]), [
            'email' => 'bob@example.test',
            'expected_form_revision' => $this->form->definition_revision,
            'expected_submission_revision' => $this->submission->submission_revision,
        ])->assertConflict();
    });
    expect($participant->fresh()->email)->toBe('alice@example.test')
        ->and($participant->fresh()->signature)->toBe('typed:Alice');
});

it('does not send a replacement recipients link or OTP to the previous phone', function () {
    $this->actingAs($this->owner, 'api');
    $this->participant->update([
        'delivery_channel' => FormSigningStep::CHANNEL_SMS,
        'phone' => '+972501234567',
        'meta' => array_merge($this->participant->meta, [
            'identity_verified_at' => now()->toIso8601String(),
            'identity_method' => 'sms_otp',
            'delivery' => ['to' => 'old-phone', 'delivered' => true],
        ]),
    ]);
    $this->postJson(route('open.forms.signing-flow.reassign', [
        $this->form->id, $this->submission->id, $this->participant->id,
    ]), [
        'email' => 'bob@example.test',
        'expected_form_revision' => $this->form->definition_revision,
        'expected_submission_revision' => $this->submission->submission_revision,
    ])->assertOk();
    $current = $this->participant->fresh();
    expect($current->phone)->toBeNull()
        ->and($current->delivery_channel)->toBe(FormSigningStep::CHANNEL_EMAIL)
        ->and($current->meta)->not->toHaveKeys(['identity_verified_at', 'identity_method', 'delivery']);
    Mail::assertQueued(\App\Mail\Forms\SigningInvitationMail::class, fn ($mail) => $mail->hasTo('bob@example.test') && $mail->afterCommit === true);
});

it('does not mint a replacement recipients live token from a stale invitation', function () {
    $stale = $this->participant->fresh();
    $this->actingAs($this->owner, 'api');
    $this->postJson(route('open.forms.signing-flow.reassign', [
        $this->form->id, $this->submission->id, $this->participant->id,
    ]), [
        'email' => 'bob@example.test',
        'expected_form_revision' => $this->form->definition_revision,
        'expected_submission_revision' => $this->submission->submission_revision,
    ])->assertOk();
    $replacementHash = $this->participant->fresh()->access_token_hash;
    Mail::fake();

    $sent = \App\Services\Signing\SigningNotifier::make()->inviteGroup([$stale], $this->form);

    expect($sent)->toBe(0)
        ->and($this->participant->fresh()->access_token_hash)->toBe($replacementHash);
    Mail::assertNothingQueued();
});

it('does not revive a delayed copy invitation after the flow is withdrawn or paused', function (string $state) {
    $cc = $this->submission->participants()->create([
        'revision' => $this->submission->revision,
        'routing_order' => 2,
        'action' => FormSigningStep::ACTION_CC,
        'status' => FormSubmissionParticipant::STATUS_COMPLETED,
        'email' => 'archive@example.test',
    ]);
    if ($state === FormSubmission::ROUTING_CANCELLED) {
        SigningFlowService::make()->cancel($this->submission, $state);
    } else {
        $this->submission->update(['routing_status' => $state]);
    }
    Mail::fake();

    $sent = \App\Services\Signing\SigningNotifier::make()->inviteGroup([$cc], $this->form);

    expect($sent)->toBe(0)
        ->and($cc->fresh()->access_token_hash)->toBeNull();
    Mail::assertNothingQueued();
})->with([
    FormSubmission::ROUTING_CANCELLED,
    FormSubmission::ROUTING_CHANGES_REQUESTED,
    FormSubmission::ROUTING_DECLINED,
    FormSubmission::ROUTING_EXPIRED,
]);

it('still delivers a copy whose signing flow successfully completed before notification', function () {
    $cc = $this->submission->participants()->create([
        'revision' => $this->submission->revision,
        'routing_order' => 2,
        'action' => FormSigningStep::ACTION_CC,
        'status' => FormSubmissionParticipant::STATUS_COMPLETED,
        'email' => 'archive@example.test',
    ]);
    $this->submission->update(['routing_status' => FormSubmission::ROUTING_COMPLETED]);

    $sent = \App\Services\Signing\SigningNotifier::make()->inviteGroup([$cc], $this->form);

    expect($sent)->toBe(1)
        ->and($cc->rawSigningToken())->toBeString()
        ->and(\App\Services\Signing\ParticipantAccessResolver::make()->resolve($cc->rawSigningToken())->mayReadContents())->toBeTrue();
    Mail::assertQueued(\App\Mail\Forms\SigningInvitationMail::class, fn ($mail) => $mail->hasTo('archive@example.test'));
});
