<?php

use App\Models\Email\EmailMessage;
use App\Models\Email\EmailRecoveryContact;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use App\Service\Email\Recovery\ManualRecoverySender;
use App\Service\Email\Recovery\RecoveryContactCoordinator;
use App\Service\Email\Recovery\RecoveryDecision;
use App\Service\Email\Recovery\RecoveryPurpose;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Str;

/**
 * Sending to one stuck person, by hand, from the row where you found them.
 *
 * The dangerous parts of this are not the sending. They are: telling the truth
 * about what will happen before anyone clicks, refusing the sends that cannot
 * be rendered honestly, and making sure a human's message and the scheduler's
 * come out of the same budget so nobody hears the same thing twice.
 */
beforeEach(function () {
    // No Mail::fake() on purpose. The outcome of a recovery send is read back
    // off the ledger row, and only the real Mail pipeline's listeners write it.
    // Faking the mailer would make every send report "uncertain" and quietly
    // stop these tests from checking the thing they exist to check.
    Config::set('opnform.admin_emails', ['manual-send-admin@example.com']);
    Config::set('opnform.moderator_emails', ['manual-send-admin@example.com']);

    config()->set([
        'email.recovery.enabled' => true,
        'email.recovery.cohort_start' => now()->subDays(30)->toIso8601String(),
        'email.recovery.onboarding_window_days' => 14,
        'email.automations.enabled' => true,
        'email.sender_identity' => [
            'name' => 'Formy',
            'address' => 'רחוב הטסט 1, תל אביב',
            'contact' => 'support@formy.test',
        ],
    ]);

    $this->artisan('email:bootstrap', ['--activate' => true])->assertSuccessful();
});

function manualSendAdmin(): User
{
    return User::factory()->create([
        'email' => 'manual-send-admin@example.com',
        'email_verified_at' => now(),
    ]);
}

function stuckUnverified(): User
{
    return User::factory()->create([
        'email_verified_at' => null,
        'created_at' => now()->subHours(2),
    ]);
}

function stuckWithoutForm(): User
{
    return User::factory()->create([
        'email_verified_at' => now()->subHours(2),
        'created_at' => now()->subHours(3),
    ]);
}

function templateUuid(string $key): string
{
    return EmailTemplate::query()->where('key', $key)->sole()->uuid;
}

it('offers the message this person is actually next in line for', function () {
    $admin = manualSendAdmin();
    $user = stuckWithoutForm();

    $body = $this->actingAs($admin)
        ->getJson("/admin/users/{$user->id}/email-options")
        ->assertSuccessful()
        ->json();

    expect($body['state']['stage'])->toBe('no_form')
        ->and($body['recommended_template_key'])->toBe('lifecycle.recovery-create-form-1')
        ->and($body['slot']['purpose'])->toBe('create_form')
        ->and($body['slot']['ordinal'])->toBe(1)
        ->and($body['slot']['replaces_automatic'])->toBeTrue()
        ->and($body['slot']['remaining'])->toBe(2);
});

it('names the verification message for somebody who never confirmed', function () {
    $admin = manualSendAdmin();
    $user = stuckUnverified();

    $body = $this->actingAs($admin)
        ->getJson("/admin/users/{$user->id}/email-options")
        ->assertSuccessful()
        ->json();

    expect($body['state']['stage'])->toBe('unverified')
        ->and($body['recommended_template_key'])->toBe('transactional.recovery-verify-email-1');
});

it('refuses to promise a replacement for somebody who is not stuck', function () {
    $admin = manualSendAdmin();
    $user = stuckWithoutForm();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $form->submissions()->create(['status' => 'completed', 'data' => []]);

    $body = $this->actingAs($admin)
        ->getJson("/admin/users/{$user->id}/email-options")
        ->assertSuccessful()
        ->json();

    expect($body['state']['stage'])->toBe('activated')
        ->and($body['slot']['purpose'])->toBeNull()
        ->and($body['slot']['replaces_automatic'])->toBeFalse()
        ->and($body['slot']['holds_until'])->toBeNull()
        ->and($body['recommended_template_key'])->toBeNull();
});

it('will not send an email whose merge tags this person cannot answer', function () {
    $admin = manualSendAdmin();
    $user = stuckWithoutForm();

    $response = $this->actingAs($admin)
        ->postJson("/admin/users/{$user->id}/send-email", [
            'template_uuid' => templateUuid('transactional.recovery-verify-email-1'),
            'request_key' => Str::uuid()->toString(),
        ])
        ->assertStatus(422)
        ->json();

    expect($response['reason'])->toBe('context_missing')
        ->and(EmailMessage::query()->where('user_id', $user->id)
            ->where('template_key', 'like', '%recovery-%')->count())->toBe(0);
});

it('marks a form-shaped template unsendable when no form is chosen', function () {
    $admin = manualSendAdmin();
    $user = stuckWithoutForm();

    $body = $this->actingAs($admin)
        ->getJson("/admin/users/{$user->id}/email-options")
        ->assertSuccessful()
        ->json();

    $finish = collect($body['templates'])->firstWhere('key', 'lifecycle.recovery-finish-form-1');

    expect($finish['requires_form'])->toBeTrue()
        ->and($finish['blockers'])->toContain('form_unavailable');
});

it('keeps a live verification link out of the preview', function () {
    $admin = manualSendAdmin();
    $user = stuckUnverified();

    $body = $this->actingAs($admin)
        ->postJson("/admin/users/{$user->id}/email-preview", [
            'template_uuid' => templateUuid('transactional.recovery-verify-email-1'),
        ])
        ->assertSuccessful()
        ->json();

    expect($body['to'])->toBe($user->email)
        ->and($body['html'])->not->toContain('signature=')
        ->and($body['blockers'])->toBe([]);
});

it('sends, claims the slot and starts the hold', function () {
    $admin = manualSendAdmin();
    $user = stuckWithoutForm();

    $body = $this->actingAs($admin)
        ->postJson("/admin/users/{$user->id}/send-email", [
            'template_uuid' => templateUuid('lifecycle.recovery-create-form-1'),
            'request_key' => Str::uuid()->toString(),
        ])
        ->assertSuccessful()
        ->json();

    $contact = EmailRecoveryContact::query()->where('user_id', $user->id)->sole();

    expect($body['outcome'])->toBe(ManualRecoverySender::OUTCOME_SENT)
        ->and($body['holds_until'])->not->toBeNull()
        ->and($contact->channel)->toBe(EmailRecoveryContact::CHANNEL_MANUAL)
        ->and($contact->ordinal)->toBe(1)
        ->and($contact->actor_id)->toBe($admin->id)
        ->and($contact->status)->toBe(EmailRecoveryContact::STATUS_SENT)
        ->and(EmailMessage::query()->where('user_id', $user->id)
            ->where('template_key', 'lifecycle.recovery-create-form-1')->count())->toBe(1);
});

it('spends the same budget the scheduler would have', function () {
    $admin = manualSendAdmin();
    $user = stuckWithoutForm();
    $sender = app(ManualRecoverySender::class);

    $this->actingAs($admin)
        ->postJson("/admin/users/{$user->id}/send-email", [
            'template_uuid' => templateUuid('lifecycle.recovery-create-form-1'),
            'request_key' => Str::uuid()->toString(),
        ])
        ->assertSuccessful();

    $options = $sender->options($user->fresh());

    expect($options['slot']['remaining'])->toBe(1)
        ->and($options['slot']['ordinal'])->toBe(2)
        ->and($options['recommended_template_key'])->toBe('lifecycle.recovery-create-form-2')
        // The scheduler now has to wait, which is the whole point: the admin's
        // message is better than the one it was going to send.
        ->and($options['schedule']['reason'])->toBe('manual_hold');
});

it('answers a double-click with the first send, not a second one', function () {
    $admin = manualSendAdmin();
    $user = stuckWithoutForm();
    $key = Str::uuid()->toString();

    $payload = [
        'template_uuid' => templateUuid('lifecycle.recovery-create-form-1'),
        'request_key' => $key,
    ];

    $this->actingAs($admin)->postJson("/admin/users/{$user->id}/send-email", $payload)
        ->assertSuccessful();
    $second = $this->actingAs($admin)->postJson("/admin/users/{$user->id}/send-email", $payload)
        ->assertSuccessful()
        ->json();

    expect($second['outcome'])->toBe(ManualRecoverySender::OUTCOME_DUPLICATE)
        ->and(EmailRecoveryContact::query()->where('user_id', $user->id)->count())->toBe(1)
        ->and(EmailMessage::query()->where('user_id', $user->id)
            ->where('template_key', 'lifecycle.recovery-create-form-1')->count())->toBe(1);
});

it('gives two admins two different messages rather than the same one twice', function () {
    $first = manualSendAdmin();
    $second = User::factory()->create([
        'email' => 'manual-send-admin-2@example.com',
        'email_verified_at' => now(),
    ]);
    Config::set('opnform.admin_emails', [$first->email, $second->email]);

    $user = stuckWithoutForm();

    $this->actingAs($first)->postJson("/admin/users/{$user->id}/send-email", [
        'template_uuid' => templateUuid('lifecycle.recovery-create-form-1'),
        'request_key' => Str::uuid()->toString(),
    ])->assertSuccessful();

    // Different person, different intention, different request key. Refusing
    // this would be wrong -- the budget has room. What must not happen is both
    // landing on ordinal 1 and the person receiving the same nudge twice.
    $body = $this->actingAs($second)->postJson("/admin/users/{$user->id}/send-email", [
        'template_uuid' => templateUuid('lifecycle.recovery-create-form-2'),
        'request_key' => Str::uuid()->toString(),
    ])->assertSuccessful()->json();

    $ordinals = EmailRecoveryContact::query()
        ->where('user_id', $user->id)
        ->where('purpose', RecoveryPurpose::CreateForm->value)
        ->pluck('ordinal')
        ->all();

    expect($body['outcome'])->toBe(ManualRecoverySender::OUTCOME_SENT)
        ->and($ordinals)->toBe([1, 2])
        // And the budget is now spent, for both of them.
        ->and(app(RecoveryContactCoordinator::class)
            ->remainingAllowance($user, RecoveryPurpose::CreateForm))->toBe(0);
});

it('refuses to send while every message in the stage is already in flight', function () {
    $admin = manualSendAdmin();
    $user = stuckWithoutForm();
    $contacts = app(RecoveryContactCoordinator::class);

    // The scheduler is mid-send on both of this stage's messages: claimed, not
    // yet resolved. Nothing has been delivered, so the allowance still looks
    // available -- and that is exactly the ambiguity that must not turn into a
    // third email.
    foreach ([1, 2] as $ignored) {
        expect($contacts->reserve(
            user: $user,
            purpose: RecoveryPurpose::CreateForm,
            channel: EmailRecoveryContact::CHANNEL_AUTOMATIC,
            requestKey: Str::uuid()->toString(),
            templateKey: 'lifecycle.recovery-create-form-1',
        ))->not->toBeNull();
    }

    $body = $this->actingAs($admin)->postJson("/admin/users/{$user->id}/send-email", [
        'template_uuid' => templateUuid('lifecycle.recovery-create-form-1'),
        'request_key' => Str::uuid()->toString(),
    ])->assertStatus(409)->json();

    expect($body['reason'])->toBe(RecoveryDecision::REASON_ALREADY_IN_FLIGHT)
        ->and(EmailRecoveryContact::query()->where('user_id', $user->id)->count())->toBe(2)
        ->and(EmailMessage::query()->where('user_id', $user->id)
            ->where('template_key', 'lifecycle.recovery-create-form-1')->count())->toBe(0);
});

it('stops sending once the budget for a purpose is spent', function () {
    $admin = manualSendAdmin();
    $user = stuckWithoutForm();

    foreach (['lifecycle.recovery-create-form-1', 'lifecycle.recovery-create-form-2'] as $key) {
        $this->actingAs($admin)->postJson("/admin/users/{$user->id}/send-email", [
            'template_uuid' => templateUuid($key),
            'request_key' => Str::uuid()->toString(),
        ])->assertSuccessful();
    }

    $body = $this->actingAs($admin)->postJson("/admin/users/{$user->id}/send-email", [
        'template_uuid' => templateUuid('lifecycle.recovery-create-form-1'),
        'request_key' => Str::uuid()->toString(),
    ])->assertStatus(422)->json();

    expect($body['reason'])->toBe('allowance_exhausted')
        ->and(EmailRecoveryContact::query()->where('user_id', $user->id)->count())->toBe(2);
});

it('refuses when the content changed while the dialog was open', function () {
    $admin = manualSendAdmin();
    $user = stuckWithoutForm();

    $this->actingAs($admin)
        ->postJson("/admin/users/{$user->id}/send-email", [
            'template_uuid' => templateUuid('lifecycle.recovery-create-form-1'),
            'request_key' => Str::uuid()->toString(),
            'expected_template_version' => 99,
        ])
        ->assertStatus(422)
        ->assertJsonValidationErrors('expected_template_version');

    expect(EmailRecoveryContact::query()->where('user_id', $user->id)->count())->toBe(0);
});

it('refuses a form that belongs to somebody else', function () {
    $admin = manualSendAdmin();
    $user = stuckWithoutForm();
    $other = stuckWithoutForm();
    $foreign = $this->createForm($other, $this->createUserWorkspace($other));

    $this->actingAs($admin)
        ->postJson("/admin/users/{$user->id}/send-email", [
            'template_uuid' => templateUuid('lifecycle.recovery-finish-form-1'),
            'request_key' => Str::uuid()->toString(),
            'form_id' => $foreign->id,
        ])
        ->assertStatus(422)
        ->assertJsonValidationErrors('form_id');
});

it('pauses proactive mail for one person without touching anyone else', function () {
    $admin = manualSendAdmin();
    $user = stuckWithoutForm();

    $this->actingAs($admin)
        ->patchJson("/admin/users/{$user->id}/email-recovery", [
            'paused' => true,
            'reason' => 'ביקש להפסיק',
        ])
        ->assertSuccessful()
        ->assertJsonPath('recovery_paused', true);

    expect($user->fresh()->isRecoveryPaused())->toBeTrue()
        ->and($user->fresh()->email_recovery_paused_by)->toBe($admin->id);

    $this->actingAs($admin)
        ->patchJson("/admin/users/{$user->id}/email-recovery", ['paused' => false])
        ->assertSuccessful()
        ->assertJsonPath('recovery_paused', false);

    expect($user->fresh()->isRecoveryPaused())->toBeFalse();
});

it('still lets an admin write to a person whose automatic mail is paused', function () {
    $admin = manualSendAdmin();
    $user = stuckWithoutForm();

    app(ManualRecoverySender::class)->setPaused($user, true, $admin, 'paused');

    $body = $this->actingAs($admin)
        ->postJson("/admin/users/{$user->id}/send-email", [
            'template_uuid' => templateUuid('lifecycle.recovery-create-form-1'),
            'request_key' => Str::uuid()->toString(),
        ])
        ->assertSuccessful()
        ->json();

    expect($body['outcome'])->toBe(ManualRecoverySender::OUTCOME_SENT);
});

it('keeps this surface away from people who are not admins', function () {
    $user = stuckWithoutForm();
    $stranger = User::factory()->create(['email_verified_at' => now()]);

    $this->actingAs($stranger)->getJson("/admin/users/{$user->id}/email-options")->assertForbidden();
    $this->actingAs($stranger)->postJson("/admin/users/{$user->id}/send-email", [
        'template_uuid' => templateUuid('lifecycle.recovery-create-form-1'),
        'request_key' => Str::uuid()->toString(),
    ])->assertForbidden();
});

it('writes what happened into the person\'s journey', function () {
    $admin = manualSendAdmin();
    $user = stuckWithoutForm();

    $this->actingAs($admin)->postJson("/admin/users/{$user->id}/send-email", [
        'template_uuid' => templateUuid('lifecycle.recovery-create-form-1'),
        'request_key' => Str::uuid()->toString(),
    ])->assertSuccessful();

    $event = \App\Models\Email\EmailJourneyEvent::query()
        ->where('user_id', $user->id)
        ->where('channel', 'manual')
        ->latest('id')
        ->first();

    expect($event)->not->toBeNull()
        ->and($event->decision)->toBe('send')
        ->and($event->actor_id)->toBe($admin->id)
        ->and($event->purpose)->toBe(RecoveryPurpose::CreateForm->value)
        ->and(data_get($event->context, 'template_key'))->toBe('lifecycle.recovery-create-form-1');
});
