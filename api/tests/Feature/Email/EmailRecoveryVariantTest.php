<?php

use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailJourneyEvent;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use App\Service\Email\EmailAutomationEngine;
use App\Service\Email\Recovery\RecoveryDecision;
use App\Service\Email\Recovery\RecoveryPolicy;
use App\Service\Email\Recovery\RecoveryPurpose;
use App\Service\Email\Recovery\RecoveryStage;
use Illuminate\Support\Facades\Mail;

/**
 * One purpose, two stages, opposite advice.
 *
 * A user with an unpublished draft and a user with a published form are both
 * "has a form, no responses", share one allowance and one journey — but telling
 * the first to share their link is useless advice, and telling the second to
 * press publish is wrong. The template is therefore chosen from the live stage
 * at send time rather than fixed when the run was enrolled, which also means
 * publishing between the first message and the second changes what arrives
 * without restarting the sequence.
 */
beforeEach(function () {
    Mail::fake();

    config()->set([
        'email.recovery.enabled' => true,
        'email.recovery.cohort_start' => now()->subYear()->toIso8601String(),
        'email.recovery.no_responses_delay_minutes' => 5,
        'email.recovery.draft_form_delay_minutes' => 5,
        'email.recovery.inactivity_grace_minutes' => 1,
        'email.recovery.max_per_day' => 5,
        'email.recovery.manual_hold_hours' => 0,
        'email.automations.enabled' => true,
        'email.send_window.categories' => [],
        'email.sender_identity.name' => 'Formy',
        'email.sender_identity.address' => '1 Example Street, Test City',
        'email.sender_identity.contact' => 'support@example.test',
    ]);

    $this->artisan('email:templates:import')->assertSuccessful();
    EmailTemplate::query()->update(['status' => EmailTemplate::STATUS_ACTIVE]);
});

/**
 * Somebody who built a form days ago, has no responses, and is not at their
 * desk right now. Everything is backdated because the policy floors every
 * stage delay at five minutes: a fixture created "now" is legitimately not due
 * yet, and a test that zeroed the delay would be testing a configuration the
 * policy refuses to accept.
 *
 * @return array{0: User, 1: \App\Models\Forms\Form}
 */
function stuckOwner(string $visibility): array
{
    $user = User::factory()->create([
        'email_verified_at' => now()->subWeek(),
        'created_at' => now()->subWeek(),
        'last_seen_at' => now()->subDay(),
        'last_present_at' => now()->subDay(),
    ]);

    $workspace = createUserWorkspace($user);
    $form = createForm($user, $workspace, ['visibility' => $visibility]);

    $form->forceFill([
        'created_at' => now()->subDays(3),
        'updated_at' => now()->subDays(3),
        'published_at' => $visibility === 'public' ? now()->subDays(3) : null,
    ])->save();

    return [$user, $form->fresh()];
}

/**
 * A recovery run parked on its send step, for a user who owns one form.
 */
function firstResponseRun(User $user, $form): EmailAutomationRun
{
    $automation = EmailAutomation::factory()->create([
        'key' => 'recovery.first-response-test',
        'trigger_event' => 'form.created',
        'recovery_purpose' => RecoveryPurpose::FirstResponse->value,
        'status' => EmailAutomation::STATUS_ACTIVE,
    ]);

    $automation->replaceSteps([[
        'position' => 1,
        'type' => 'send',
        'template_key' => 'lifecycle.recovery-finish-form-1',
        'conditions' => [],
    ]]);

    return EmailAutomationRun::factory()->create([
        'email_automation_id' => $automation->id,
        'user_id' => $user->id,
        'email' => $user->email,
        'subject_type' => $form->getMorphClass(),
        'subject_id' => $form->id,
        'status' => EmailAutomationRun::STATUS_ACTIVE,
        'current_position' => 0,
        'next_run_at' => now()->subMinute(),
        'is_shadow' => false,
    ]);
}

/**
 * The last recovery message we tried to send.
 *
 * Filtered to recovery keys on purpose: creating a form sends its own
 * confirmation mail, and simply taking the newest ledger row makes this
 * assertion depend on insert order between two unrelated sends.
 */
function sentRecoveryTemplateKey(): ?string
{
    return EmailMessage::query()
        ->where('template_key', 'like', '%recovery-%')
        ->latest('id')
        ->value('template_key');
}

it('offers a draft owner help publishing, not help sharing', function () {
    [$user, $form] = stuckOwner('draft');

    firstResponseRun($user, $form);
    app(EmailAutomationEngine::class)->tick();
    expect(sentRecoveryTemplateKey())->toBe('lifecycle.recovery-finish-form-1');
});

it('switches to sharing help once the form is published', function () {
    [$user, $form] = stuckOwner('public');

    firstResponseRun($user, $form);
    app(EmailAutomationEngine::class)->tick();

    // The step still names the draft template. The stage overrules it.
    expect(sentRecoveryTemplateKey())->toBe('lifecycle.recovery-first-response-1');
});

it('keeps the declared template when the stage names one that is not installed', function () {
    config()->set('email.recovery.templates.first_response.published_no_responses', ['lifecycle.does-not-exist']);

    [$user, $form] = stuckOwner('public');

    firstResponseRun($user, $form);
    app(EmailAutomationEngine::class)->tick();

    expect(sentRecoveryTemplateKey())->toBe('lifecycle.recovery-finish-form-1');
});

it('refuses a variant that renders from a different trigger', function () {
    // Same purpose, wrong context: this template expects a user and no form.
    config()->set('email.recovery.templates.first_response.published_no_responses', [
        'lifecycle.recovery-create-form-1',
    ]);

    [$user, $form] = stuckOwner('public');

    firstResponseRun($user, $form);
    app(EmailAutomationEngine::class)->tick();

    expect(sentRecoveryTemplateKey())->toBe('lifecycle.recovery-finish-form-1');
});

it('reads the sequence in order and stops when it runs out', function () {
    $policy = app(RecoveryPolicy::class);

    expect($policy->templateFor(RecoveryPurpose::FirstResponse, RecoveryStage::DraftForm, 1))
        ->toBe('lifecycle.recovery-finish-form-1')
        ->and($policy->templateFor(RecoveryPurpose::FirstResponse, RecoveryStage::DraftForm, 2))
        ->toBe('lifecycle.recovery-finish-form-2')
        ->and($policy->templateFor(RecoveryPurpose::FirstResponse, RecoveryStage::DraftForm, 3))
        ->toBeNull()
        ->and($policy->templateFor(RecoveryPurpose::FirstResponse, RecoveryStage::DraftForm, 0))
        ->toBeNull();
});

it('lists every message a purpose can send, for the admin to choose from', function () {
    expect(app(RecoveryPolicy::class)->templatesFor(RecoveryPurpose::FirstResponse))->toBe([
        'lifecycle.recovery-finish-form-1',
        'lifecycle.recovery-finish-form-2',
        'lifecycle.recovery-first-response-1',
        'lifecycle.recovery-first-response-2',
    ]);
});

it('ships a template for every stage that has something to say', function () {
    $policy = app(RecoveryPolicy::class);

    foreach (RecoveryStage::cases() as $stage) {
        $purpose = $stage->purpose();

        if ($purpose === null) {
            continue;
        }

        $key = $policy->templateFor($purpose, $stage, 1);

        expect($key)->not->toBeNull("stage {$stage->value} has no first message")
            ->and(file_exists(database_path('email-templates/'.$key.'.json')))
            ->toBeTrue("template {$key} is configured but not shipped");
    }
});

/**
 * The journey exists to explain silence, so every way a message can fail to
 * arrive after the rules said yes has to leave a mark. These are the two that
 * happen outside the gate, downstream of a decision that was already made in
 * the person's favour.
 */
function journeyReasons(User $user): array
{
    return EmailJourneyEvent::query()
        ->where('user_id', $user->id)
        ->orderBy('id')
        ->pluck('reason')
        ->filter()
        ->values()
        ->all();
}

it('writes down a hold for quiet hours instead of leaving a gap', function () {
    [$user, $form] = stuckOwner('public');

    // The most ordinary reason a Formy email waits -- night here, but the same
    // branch serves Shabbat and festivals. Before this was recorded, an
    // operator asking "why did nothing arrive last night" found an empty
    // history and no way to tell a deliberate hold from a broken scheduler.
    config()->set('email.send_window.categories', ['lifecycle']);
    // Tonight rather than a fixed date: travelling to a past date would put
    // the backdated fixtures in the future and the gate would answer "not due"
    // long before the window was ever consulted. 23:30 is inside quiet hours
    // (21:00-08:00) whenever this runs.
    $this->travelTo(now()->setTimezone('Asia/Jerusalem')->setTime(23, 30));

    firstResponseRun($user, $form);
    app(EmailAutomationEngine::class)->tick();

    expect(journeyReasons($user))->toContain(RecoveryDecision::REASON_SEND_WINDOW)
        ->and(sentRecoveryTemplateKey())->toBeNull();
});

it('writes down a handoff the mailer never confirmed', function () {
    [$user, $form] = stuckOwner('public');

    firstResponseRun($user, $form);
    app(EmailAutomationEngine::class)->tick();

    // A faked mailer accepts the message but reports no verdict, which is the
    // same shape as a real transport that takes it and says nothing. Either
    // way the person has a claimed slot, so the journey must say something
    // rather than show a decision with no outcome.
    expect(journeyReasons($user))->not->toBeEmpty();
});
