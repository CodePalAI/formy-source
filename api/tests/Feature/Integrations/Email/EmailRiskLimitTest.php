<?php

use App\Events\Forms\FormSubmitted;
use App\Integrations\Handlers\EmailIntegration;
use App\Listeners\Forms\NotifyFormSubmission;
use App\Models\AdminAlert;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\FormIntegrationsEvent;
use App\Models\User;
use App\Notifications\Forms\FormEmailNotification;
use Illuminate\Log\Events\MessageLogged;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Notification;

/*
 * The anti-phishing limit for brand-new accounts
 * (EmailIntegration::riskLimitReached): a workspace whose owners all signed up
 * in the last three days, past RISKY_USERS_LIMIT submissions, may still email
 * its own verified members, but not an answer-derived address or anyone else.
 * A held-back run is reported once per workspace as an admin alert, never as
 * an error log per submission. Form 674, 2 Nov 2026.
 */

/** Pushes a form's workspace to the risk threshold without 120 model events. */
function reachRiskThreshold($form): void
{
    $now = now();
    DB::table('form_submissions')->insert(array_fill(0, EmailIntegration::RISKY_USERS_LIMIT, [
        'form_id' => $form->id,
        'status' => FormSubmission::STATUS_COMPLETED,
        'data' => '{}',
        'created_at' => $now,
        'updated_at' => $now,
    ]));
    $form->workspace->forget('submissions_count');
    $form->workspace->forget('is_risky');
}

function riskEmailIntegration($test, $form, string $sendTo): FormIntegration
{
    return FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'email',
        'status' => FormIntegration::STATUS_ACTIVE,
        'data' => [
            'send_to' => $sendTo,
            'sender_name' => 'Formy',
            'subject' => 'New response',
            'email_content' => 'A new response arrived.',
            'include_submission_data' => true,
        ],
    ]);
}

function runRiskEmail($form, FormIntegration $integration, array $answers = []): FormIntegrationsEvent
{
    $form->load('workspace', 'creator');
    NotifyFormSubmission::getIntegrationHandler(new FormSubmitted($form, $answers), $integration)->run();

    return $integration->events()->latest('id')->firstOrFail();
}

beforeEach(function () {
    config(['opnform.admin_emails' => ['ops@example.test']]);
    Notification::fake();
});

it('lets a new account email its own verified owner past the threshold', function () {
    $user = $this->actingAsUser();
    expect($user->is_risky)->toBeTrue();
    $form = $this->createForm($user, $this->createUserWorkspace($user));
    $integration = riskEmailIntegration($this, $form, $user->email);
    reachRiskThreshold($form);

    $event = runRiskEmail($form, $integration);

    expect($form->workspace->is_risky)->toBeTrue()
        ->and($form->workspace->submissions_count)->toBeGreaterThanOrEqual(EmailIntegration::RISKY_USERS_LIMIT)
        ->and($event->status)->toBe(FormIntegrationsEvent::STATUS_SUCCESS);
    Notification::assertSentOnDemand(FormEmailNotification::class, fn ($n, $c, $notifiable) => ($notifiable->routes['mail'] ?? null) === $user->email);
    expect(AdminAlert::query()->count())->toBe(0);
});

it('matches the owner address case-insensitively', function () {
    $user = $this->actingAsUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user));
    $integration = riskEmailIntegration($this, $form, mb_strtoupper($user->email));
    reachRiskThreshold($form);

    expect(runRiskEmail($form, $integration)->status)->toBe(FormIntegrationsEvent::STATUS_SUCCESS);
});

it('holds back an answer-derived recipient for a new account', function () {
    $user = $this->actingAsTierUser('basic');
    $form = $this->createForm($user, $this->createUserWorkspace($user), [
        'properties' => [['id' => 'customer_email', 'name' => 'Email', 'type' => 'email']],
    ]);
    $integration = riskEmailIntegration($this, $form, '<span mention="true" mention-field-id="customer_email" mention-fallback=""></span>');
    reachRiskThreshold($form);

    $event = runRiskEmail($form, $integration, ['customer_email' => $user->email]);

    expect($event->status)->toBe(FormIntegrationsEvent::STATUS_ERROR)
        ->and($event->data->reason)->toBe(trans('messages.integration.email_temporarily_blocked'));
    Notification::assertNothingSent();
});

it('holds back an outside address for a new account', function () {
    $user = $this->actingAsTierUser('basic');
    $form = $this->createForm($user, $this->createUserWorkspace($user));
    $integration = riskEmailIntegration($this, $form, $user->email.', stranger@example.com');
    reachRiskThreshold($form);

    expect(runRiskEmail($form, $integration)->status)->toBe(FormIntegrationsEvent::STATUS_ERROR);
    Notification::assertNothingSent();
});

it('holds back a member whose email is not verified', function () {
    $user = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($user);
    $member = User::factory()->create(['email' => 'member@example.com', 'email_verified_at' => null]);
    $workspace->users()->attach($member->id, ['role' => 'user']);
    $form = $this->createForm($user, $workspace);
    $integration = riskEmailIntegration($this, $form, 'member@example.com');
    reachRiskThreshold($form);

    expect(runRiskEmail($form, $integration)->status)->toBe(FormIntegrationsEvent::STATUS_ERROR);
    Notification::assertNothingSent();

    // The same member, verified, is one of the account's own people.
    $member->forceFill(['email_verified_at' => now()])->save();
    expect(runRiskEmail($form, $integration)->status)->toBe(FormIntegrationsEvent::STATUS_SUCCESS);
});

it('leaves an established account unchanged', function () {
    $user = $this->actingAsTierUser('basic');
    $user->forceFill(['created_at' => now()->subDays(10)])->save();
    $form = $this->createForm($user, $this->createUserWorkspace($user));
    $integration = riskEmailIntegration($this, $form, 'stranger@example.com');
    reachRiskThreshold($form);

    expect($form->workspace->is_risky)->toBeFalse()
        ->and(runRiskEmail($form, $integration)->status)->toBe(FormIntegrationsEvent::STATUS_SUCCESS);
    Notification::assertSentOnDemand(FormEmailNotification::class);
});

it('leaves a new account under the threshold unchanged', function () {
    $user = $this->actingAsTierUser('basic');
    $form = $this->createForm($user, $this->createUserWorkspace($user));
    $integration = riskEmailIntegration($this, $form, 'stranger@example.com');

    expect(runRiskEmail($form, $integration)->status)->toBe(FormIntegrationsEvent::STATUS_SUCCESS);
});

it('reports a held-back run once per workspace as an admin alert, never as an error log', function () {
    $logged = [];
    Log::listen(function (MessageLogged $message) use (&$logged) {
        $logged[] = [$message->level, $message->message];
    });
    $user = $this->actingAsTierUser('basic');
    $form = $this->createForm($user, $this->createUserWorkspace($user));
    $integration = riskEmailIntegration($this, $form, 'stranger@example.com');
    reachRiskThreshold($form);

    runRiskEmail($form, $integration);
    runRiskEmail($form, $integration);

    $alerts = AdminAlert::query()->where('type', AdminAlert::TYPE_EMAIL_RISK_LIMIT)->get();
    expect($alerts)->toHaveCount(1)
        ->and($alerts[0]->user_id)->toBe($user->id)
        ->and($alerts[0]->target_type)->toBe('Workspace')
        ->and((string) $alerts[0]->target_id)->toBe((string) $form->workspace_id)
        ->and($alerts[0]->meta['repeat_count'])->toBe(2)
        ->and($integration->events()->where('status', FormIntegrationsEvent::STATUS_ERROR)->count())->toBe(2);

    $levels = array_column($logged, 0);
    expect(array_intersect($levels, ['error', 'critical', 'alert', 'emergency']))->toBe([])
        ->and(array_filter($logged, fn ($entry) => $entry === ['warning', 'Email integration held back by the new-account risk limit']))->toHaveCount(2);
});

/*
 * The admin's early exemption (EmailRiskExemption): a marker on an owner,
 * set and cleared only from the admin console, audited on every toggle.
 */

it('lets a reviewed new account email outside recipients, and stops again when the exemption is removed', function () {
    $user = $this->actingAsTierUser('basic');
    $form = $this->createForm($user, $this->createUserWorkspace($user));
    $integration = riskEmailIntegration($this, $form, 'stranger@example.com');
    reachRiskThreshold($form);
    $admin = User::factory()->create(['email' => 'risk-admin@example.test']);
    config(['opnform.admin_emails' => ['risk-admin@example.test']]);

    $this->actingAs($admin)->putJson("/admin/users/{$user->id}/email-risk-exemption", ['exempt' => true, 'reason' => 'Reviewed: a school survey'])
        ->assertSuccessful()
        ->assertJsonPath('data.email_risk_exempt.by', $admin->id)
        ->assertJsonPath('data.email_risk_exempt.reason', 'Reviewed: a school survey');

    expect(runRiskEmail($form, $integration)->status)->toBe(FormIntegrationsEvent::STATUS_SUCCESS);
    Notification::assertSentOnDemand(FormEmailNotification::class, fn ($n, $c, $notifiable) => ($notifiable->routes['mail'] ?? null) === 'stranger@example.com');

    $this->actingAs($admin)->putJson("/admin/users/{$user->id}/email-risk-exemption", ['exempt' => false])
        ->assertSuccessful()
        ->assertJsonPath('data.email_risk_exempt', null);

    expect(runRiskEmail($form, $integration)->status)->toBe(FormIntegrationsEvent::STATUS_ERROR);

    $audit = \App\Models\AdminAuditLog::query()->where('action', 'user.email_risk_exemption')->orderBy('id')->get();
    expect($audit)->toHaveCount(2)
        ->and($audit[0]->actor_id)->toBe($admin->id)
        ->and($audit[0]->meta)->toMatchArray(['exempt' => true, 'reason' => 'Reviewed: a school survey'])
        ->and($audit[1]->meta)->toMatchArray(['exempt' => false]);
});

it('exempts the workspace when any of its owners holds the marker', function () {
    $owner = $this->actingAsTierUser('basic');
    $workspace = $this->createUserWorkspace($owner);
    $coOwner = User::factory()->create();
    $workspace->users()->attach($coOwner->id, ['role' => 'admin']);
    \App\Service\Integrations\EmailRiskExemption::set($coOwner, true, $owner, 'reviewed');
    $form = $this->createForm($owner, $workspace);
    $integration = riskEmailIntegration($this, $form, 'stranger@example.com');
    reachRiskThreshold($form);

    expect(runRiskEmail($form, $integration)->status)->toBe(FormIntegrationsEvent::STATUS_SUCCESS);
});

it('lets only an admin set the exemption, with a reason', function () {
    $user = User::factory()->create();
    $stranger = User::factory()->create();
    config(['opnform.admin_emails' => ['risk-admin@example.test'], 'opnform.moderator_emails' => [$stranger->email]]);
    $admin = User::factory()->create(['email' => 'risk-admin@example.test']);

    $this->putJson("/admin/users/{$user->id}/email-risk-exemption", ['exempt' => true, 'reason' => 'x'])->assertStatus(401);
    $this->actingAs($stranger)->putJson("/admin/users/{$user->id}/email-risk-exemption", ['exempt' => true, 'reason' => 'x'])->assertStatus(403);
    $this->actingAs($admin)->putJson("/admin/users/{$user->id}/email-risk-exemption", ['exempt' => true])
        ->assertStatus(422)->assertJsonValidationErrors('reason');

    expect(\App\Service\Integrations\EmailRiskExemption::forUser($user->refresh()))->toBeNull()
        ->and(\App\Models\AdminAuditLog::query()->where('action', 'user.email_risk_exemption')->count())->toBe(0);
});

it('shows the window and the exemption on the admin user record', function () {
    $user = User::factory()->create();
    config(['opnform.admin_emails' => ['risk-admin@example.test']]);
    $admin = User::factory()->create(['email' => 'risk-admin@example.test']);

    $this->actingAs($admin)->getJson("/admin/users/{$user->id}")
        ->assertSuccessful()
        ->assertJsonPath('data.email_risk_exempt', null)
        ->assertJsonPath('data.email_risk_window_ends_at', $user->created_at->copy()->addDays(3)->toIso8601String());
});

it('keeps the exemption out of the native entitlement seal', function () {
    $user = User::factory()->create();
    $before = app(\App\Service\Plans\NativeEntitlementManifest::class)->fingerprint();
    \App\Service\Integrations\EmailRiskExemption::set($user, true, $user, 'reviewed');

    expect(app(\App\Service\Plans\NativeEntitlementManifest::class)->fingerprint())->toBe($before)
        ->and(\App\Service\FeatureFlags\FeatureFlags::knownKeys())->not->toContain('email_risk_exempt');
});
