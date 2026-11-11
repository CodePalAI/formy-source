<?php

use App\Jobs\Signing\PublishSigningReminder;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Models\Forms\SigningReminderPublication;
use App\Service\Plans\NativeEntitlementRoots;
use App\Services\Signing\SigningFlowService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Tests\Helpers\NativeSigningCancellation;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

/*
|--------------------------------------------------------------------------
| Chasing people, and giving up on them
|--------------------------------------------------------------------------
|
| Both halves matter and they fail in opposite directions. Without reminders
| a chain dies quietly in somebody's inbox and the owner never learns why.
| Without expiry a signing link stays live indefinitely, so a forwarded email
| from a year ago can still sign a contract.
|
| The cap in the middle is what keeps us out of spam folders: chasing someone
| forever trains them to filter us, which breaks the next document too.
|
*/

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
        'signing.reminders.after_hours' => 72,
        'signing.reminders.max_per_participant' => 3,
        'mail.default' => 'smtp',
        'mail.mailers.smtp.host' => 'smtp.example.test',
    ]);
    NativeSigningCancellation::advanceFixtureConfiguration();

    Mail::fake();
    Queue::fake([PublishSigningReminder::class]);

    $this->owner = $this->actingAsUser($this->createProUser());
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->form = $this->createForm($this->owner, $this->workspace);
    $this->form->update(['signing_flow_enabled' => true]);

    FormSigningStep::factory()->forForm($this->form)->atOrder(1)
        ->create(['assigned_email' => 'manager@example.com', 'action' => FormSigningStep::ACTION_APPROVE]);
    FormSigningStep::factory()->forForm($this->form)->atOrder(2)
        ->create(['assigned_email' => 'director@example.com', 'action' => FormSigningStep::ACTION_APPROVE]);

    $this->submission = $this->form->submissions()->create([
        'data' => ['x' => 'y'],
        'status' => 'completed',
        'is_signed' => true,
    ]);

    $due = SigningFlowService::make()->initiate($this->submission, $this->form->fresh());
    $this->submission->refresh();

    // Invite them the way production does, so they hold a real link with a
    // real expiry rather than a hand-forged status.
    $this->manager = $due[0];
    \App\Services\Signing\SigningNotifier::make()->inviteGroup([$this->manager], $this->form->fresh());
    $this->manager->refresh();
    $this->form->refresh();

    Mail::fake();
});

function runReminders()
{
    return test()->artisan('formy:process-signing-reminders');
}

it('leaves someone alone before the reminder window', function () {
    $this->travel(50)->hours();

    runReminders()->assertSuccessful();

    Mail::assertNothingQueued();
    expect($this->manager->fresh()->reminder_count)->toBe(0);
});

it('nudges someone who has gone quiet past the window', function () {
    $this->travel(80)->hours();

    runReminders()->assertSuccessful();

    Mail::assertQueued(
        \App\Mail\Forms\SigningInvitationMail::class,
        fn ($mail) => $mail->hasTo('manager@example.com')
    );

    expect($this->manager->fresh()->reminder_count)->toBe(1);
});

it('gives the reminder a working link rather than resending a dead one', function () {
    $stale = $this->manager->access_token_hash;

    $this->travel(80)->hours();
    runReminders()->assertSuccessful();

    // A nudge is most needed exactly when the original link has lapsed, so
    // resending the same dead token would be useless.
    expect($this->manager->fresh()->access_token_hash)->not->toBe($stale);
});

it('never chases somebody the chain has not reached yet', function () {
    $this->travel(80)->hours();

    runReminders()->assertSuccessful();

    // Reminding a later signer about a document they cannot act on is the
    // fastest way to teach every recipient that our email can be ignored.
    Mail::assertNotQueued(
        \App\Mail\Forms\SigningInvitationMail::class,
        fn ($mail) => $mail->hasTo('director@example.com')
    );
});

it('stops chasing after the cap', function () {
    for ($i = 0; $i < 6; $i++) {
        $this->travel(80)->hours();
        runReminders()->assertSuccessful();
    }

    expect($this->manager->fresh()->reminder_count)->toBe(3);
});

it('does not chase somebody who already acted', function () {
    $this->manager->forceFill([
        'status' => FormSubmissionParticipant::STATUS_COMPLETED,
        'decision' => FormSubmissionParticipant::DECISION_APPROVED,
    ])->save();

    $this->travel(80)->hours();
    runReminders()->assertSuccessful();

    Mail::assertNothingQueued();
});

it('retires a link that has run out of time', function () {
    $this->travel(20)->days();

    runReminders()->assertSuccessful();

    $manager = $this->manager->fresh();

    // A live link on a lapsed document means a forwarded email from months
    // ago can still sign a contract.
    expect($manager->status)->toBe(FormSubmissionParticipant::STATUS_EXPIRED)
        ->and($manager->access_token_hash)->toBeNull();
});

it('closes a chain whose last outstanding step expired', function () {
    $this->travel(20)->days();

    runReminders()->assertSuccessful();

    $this->submission->refresh();

    // Left in progress, an expired chain looks exactly like a manager who is
    // merely slow, and the owner never learns it needs them.
    expect($this->submission->routing_status)->toBe(FormSubmission::ROUTING_EXPIRED);
});

it('does not expire a link that is still in date', function () {
    $this->travel(3)->days();

    runReminders()->assertSuccessful();

    expect($this->manager->fresh()->status)->not->toBe(FormSubmissionParticipant::STATUS_EXPIRED);
});

it('leaves a finished chain completely alone', function () {
    SigningFlowService::make()->cancel($this->submission, FormSubmission::ROUTING_CANCELLED);

    $this->travel(30)->days();
    runReminders()->assertSuccessful();

    Mail::assertNothingQueued();

    expect($this->submission->fresh()->routing_status)->toBe(FormSubmission::ROUTING_CANCELLED);
});

it('can be switched off entirely', function () {
    config(['signing.reminders.max_per_participant' => 0]);

    $this->travel(80)->hours();
    runReminders()->assertSuccessful();

    Mail::assertNothingQueued();
});

it('will not let the reminder button be used as a mail hose', function () {
    // A manual button that mails somebody who is not our customer, on a page
    // an owner can hold open. Clicking it as fast as the page allows is
    // harassment to the recipient and a spam complaint to us.
    config(['signing.abuse.remind_cooldown_minutes' => 15]);
    expect(DB::transactionLevel())->toBe(0)
        ->and(app(NativeEntitlementRoots::class)->current())->toBeNull();

    $route = route('open.forms.signing-flow.remind', [
        'id' => $this->form->id,
        'submissionId' => $this->submission->id,
    ]);

    $reviewed = [
        'expected_form_revision' => $this->form->definition_revision,
        'expected_submission_revision' => $this->submission->submission_revision,
    ];
    $this->postJson($route, $reviewed)->assertOk()->assertJsonPath('reminded', 1);
    $first = SigningReminderPublication::where('submission_id', $this->submission->id)->sole();
    expect(Str::isUuid($first->uuid))->toBeTrue()
        ->and($first->participant_id)->toBe($this->manager->id)
        ->and($first->state)->toBe(SigningReminderPublication::PENDING)
        ->and($first->token_hash)->toBe($this->manager->fresh()->access_token_hash);
    Queue::assertPushed(PublishSigningReminder::class, fn ($job) => $job->publicationUuid === $first->uuid);

    $this->postJson($route, $reviewed)->assertStatus(429);
    expect(SigningReminderPublication::where('submission_id', $this->submission->id)->count())->toBe(1)
        ->and($this->manager->fresh()->access_token_hash)->toBe($first->token_hash);
    Queue::assertPushed(PublishSigningReminder::class, 1);

    $this->travel(16)->minutes();

    $this->postJson($route, $reviewed)->assertOk()->assertJsonPath('reminded', 1);
    $publications = SigningReminderPublication::where('submission_id', $this->submission->id)->orderBy('id')->get();
    expect($publications)->toHaveCount(2)
        ->and($publications->pluck('uuid')->unique())->toHaveCount(2)
        ->and($publications->last()->token_hash)->toBe($this->manager->fresh()->access_token_hash);
    foreach ($publications as $publication) {
        Queue::assertPushed(PublishSigningReminder::class, fn ($job) => $job->publicationUuid === $publication->uuid);
    }
    Queue::assertPushed(PublishSigningReminder::class, 2);
});

it('sends a reminder immediately when the cooldown is switched off', function () {
    config(['signing.abuse.remind_cooldown_minutes' => 0]);
    expect(DB::transactionLevel())->toBe(0)
        ->and(app(NativeEntitlementRoots::class)->current())->toBeNull();

    $route = route('open.forms.signing-flow.remind', [
        'id' => $this->form->id,
        'submissionId' => $this->submission->id,
    ]);

    $reviewed = [
        'expected_form_revision' => $this->form->definition_revision,
        'expected_submission_revision' => $this->submission->submission_revision,
    ];
    $this->postJson($route, $reviewed)->assertOk()->assertJsonPath('reminded', 1);
    $this->postJson($route, $reviewed)->assertOk()->assertJsonPath('reminded', 1);
    $publications = SigningReminderPublication::where('submission_id', $this->submission->id)->get();
    expect($publications)->toHaveCount(2)
        ->and($publications->pluck('uuid')->unique())->toHaveCount(2)
        ->and($publications->pluck('participant_id')->unique()->all())->toBe([$this->manager->id]);
    foreach ($publications as $publication) {
        expect(Str::isUuid($publication->uuid))->toBeTrue()
            ->and($publication->state)->toBe(SigningReminderPublication::PENDING);
        Queue::assertPushed(PublishSigningReminder::class, fn ($job) => $job->publicationUuid === $publication->uuid);
    }
    Queue::assertPushed(PublishSigningReminder::class, 2);
});
