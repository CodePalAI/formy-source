<?php

use App\Http\Resources\FormResource;
use App\Mail\PlanTrialStartedEmail;
use App\Mail\ProGrantEndedEmail;
use App\Mail\ProGrantExpiringSoonEmail;
use App\Models\Billing\ProGrantOffer;
use App\Jobs\Billing\StartPlanTrial;
use App\Models\Forms\Form;
use App\Models\Partners\PartnerConnection;
use App\Models\User;
use App\Service\Fireberry\Connect\FireberryProvisioner;
use App\Service\Admin\AdminSubscriptionService;
use App\Service\Admin\GrantDuration;
use App\Service\Plans\PlanPolicy;
use App\Service\Plans\PlanTrialService;
use App\Http\Controllers\SubscriptionController;
use App\Listeners\Billing\HandleSubscriptionCreated;
use App\Events\Billing\SubscriptionCreated;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Illuminate\Events\CallQueuedListener;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;

/**
 * The signature-form trial: 14 days of Basic, once per account, started by
 * the first public form that collects signatures (`hybrid`, the default, and
 * `auto`). phpunit.xml keeps it off for
 * every other test, because any fixture that publishes a signature form would
 * otherwise move its owner onto Basic.
 */
beforeEach(function () {
    config([
        'formy.plan_trial.enabled' => true,
        'formy.plan_trial.tier' => 'basic',
        'formy.plan_trial.days' => 14,
        // These tests cover starting on publish, in the default `hybrid`
        // mode; the opt-in offer (`hybrid` and `offer`) is covered in
        // PlanTrialOfferTest.
        'formy.plan_trial.start' => 'hybrid',
        'formy.pricing_enabled' => true,
        // These tests run at the real time of day; holding the trial's emails
        // for the send window is covered in PlanTrialEmailWindowTest.
        'email.send_window.categories' => [],
    ]);
    Mail::fake();
    // Production runs queued listeners on Horizon, after the grant commits.
    // The suite's `sync` queue would run HandleSubscriptionCreated inline,
    // inside the entitlement write that created the subscription, which that
    // write refuses — the same as it would for a staff grant to a user who
    // already has forms. Faking queued listeners keeps that one where
    // production runs it (the first test asserts it is still pushed), while
    // the StartPlanTrial job itself still runs.
    Queue::fake([CallQueuedListener::class]);
});

function trialSignatureField(): array
{
    return ['id' => 'sig_1', 'name' => 'חתימה', 'type' => 'signature', 'required' => true, 'hidden' => false];
}

function trialTextField(): array
{
    return ['id' => 'txt_1', 'name' => 'שם', 'type' => 'text', 'required' => false, 'hidden' => false];
}

function trialOfferFor(User $user): ?ProGrantOffer
{
    return ProGrantOffer::where('user_id', $user->id)->where('source', ProGrantOffer::SOURCE_TRIAL)->first();
}

it('keeps its settings out of the fingerprinted plans config', function () {
    // NativeEntitlementManifest hashes the whole `plans` config. A key added
    // there changes the sealed fingerprint on deploy, and every entitlement
    // scope throws until an operator re-seals under maintenance.
    expect(config('plans'))->not->toHaveKey('trial')
        ->and(config('formy.plan_trial'))->toHaveKeys(['enabled', 'tier', 'days']);
});

it('starts a 14-day Basic trial when a Free owner publishes a signature form', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);

    $form = $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialTextField(), trialSignatureField()]]);

    $offer = trialOfferFor($user);
    expect($offer)->not->toBeNull()
        ->and($offer->status)->toBe(ProGrantOffer::STATUS_ACCEPTED)
        ->and($offer->tier)->toBe('basic')
        ->and($offer->granted_by_id)->toBeNull()
        ->and((int) round(Carbon::now()->diffInDays($offer->access_ends_at, true)))->toBe(14);

    $user->flushCache();
    $fresh = $user->fresh();
    expect($fresh->plan_tier)->toBe('basic')
        ->and(PlanPolicy::tierForWorkspace($workspace->fresh()))->toBe('basic')
        ->and($fresh->active_plan_grant['source'])->toBe('trial')
        ->and($fresh->active_plan_grant['tier'])->toBe('basic')
        ->and($fresh->active_plan_grant['days_left'])->toBe(14);

    Mail::assertSent(PlanTrialStartedEmail::class, fn ($mail) => $mail->hasTo($user->email) && $mail->days === 14);
    expect($form->fresh()->visibility)->toBe('public');
    // The subscription listener is still queued, as for any new subscription;
    // it leaves a grant's forms alone (see "does not rewrite the owner's forms").
    Queue::assertPushed(CallQueuedListener::class, fn ($job) => $job->class === HandleSubscriptionCreated::class);
});

it('starts the trial when a draft signature form is published through the editor', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'draft', 'properties' => [trialSignatureField()]]);
    expect(trialOfferFor($user))->toBeNull();

    $payload = (new FormResource($form))->toArray(request());
    $payload['visibility'] = 'public';
    $this->putJson(route('open.forms.update', $form), $payload, ['If-Match' => $payload['etag']])
        ->assertSuccessful();

    expect(trialOfferFor($user))->not->toBeNull();
    Mail::assertSent(PlanTrialStartedEmail::class, 1);
});

it('starts the trial when an already public form gains a signature field', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialTextField()]]);
    expect(trialOfferFor($user))->toBeNull();

    $form->properties = [trialTextField(), trialSignatureField()];
    $form->save();

    expect(trialOfferFor($user))->not->toBeNull();
});

it('starts the trial for a public form that routes a signing flow', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);

    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialTextField()], 'signing_flow_enabled' => true]);

    expect(trialOfferFor($user))->not->toBeNull();
});

it('does not start a trial for forms that collect no signature, or are not public', function (string $visibility, array $properties) {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);

    $this->createForm($user, $workspace, ['visibility' => $visibility, 'properties' => $properties]);

    expect(trialOfferFor($user))->toBeNull();
    Mail::assertNotSent(PlanTrialStartedEmail::class);
})->with([
    'public, no signature' => ['public', [trialTextField()]],
    'draft with signature' => ['draft', [trialSignatureField()]],
    'closed with signature' => ['closed', [trialSignatureField()]],
]);

it('gives each account one trial, ever', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);

    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialSignatureField()]]);
    expect(trialOfferFor($user))->not->toBeNull();

    // The trial runs out and lapses back to Free…
    Carbon::setTestNow(Carbon::now()->addDays(15));
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();
    $user->flushCache();
    expect($user->fresh()->plan_tier)->toBe('free');

    // …and a later signature form does not start another one.
    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialSignatureField()]]);

    expect(ProGrantOffer::where('user_id', $user->id)->where('source', ProGrantOffer::SOURCE_TRIAL)->count())->toBe(1);
    Mail::assertSent(PlanTrialStartedEmail::class, 1);
    Carbon::setTestNow();
});

it('skips accounts that already pay, or ever held a subscription or a staff grant', function (string $case) {
    $user = match ($case) {
        'paying' => $this->createProUser(),
        'cancelled subscriber' => tap($this->createProUser(), fn (User $user) => $user->subscriptions()->update(['status' => 'canceled'])),
        'past staff grant' => tap($this->createUser(), function (User $user) {
            app(AdminSubscriptionService::class)->grantTier($user, 'lite', GrantDuration::days(3));
            app(AdminSubscriptionService::class)->revokeManualGrants($user);
        }),
    };
    $user->flushCache();
    $workspace = $this->createUserWorkspace($user);

    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialSignatureField()]]);

    expect(trialOfferFor($user))->toBeNull();
    Mail::assertNotSent(PlanTrialStartedEmail::class);
})->with(['paying', 'cancelled subscriber', 'past staff grant']);

it('skips staff accounts', function () {
    config(['opnform.admin_emails' => ['boss@example.com']]);
    $admin = $this->createUser(['email' => 'boss@example.com']);
    $workspace = $this->createUserWorkspace($admin);

    $this->createForm($admin, $workspace, ['visibility' => 'public', 'properties' => [trialSignatureField()]]);

    expect(trialOfferFor($admin))->toBeNull();
});

it('does nothing when the trial or pricing is switched off', function (array $config) {
    config($config);
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);

    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialSignatureField()]]);

    expect(trialOfferFor($user))->toBeNull();
})->with([
    'trial off' => [['formy.plan_trial.enabled' => false]],
    'pricing off' => [['formy.pricing_enabled' => false]],
]);

it('does not start a trial for a save that is rolled back', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);

    try {
        \Illuminate\Support\Facades\DB::transaction(function () use ($user, $workspace) {
            $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialSignatureField()]]);
            throw new RuntimeException('rolled back');
        });
    } catch (RuntimeException) {
    }

    expect(trialOfferFor($user))->toBeNull();
    Mail::assertNotSent(PlanTrialStartedEmail::class);
});

it('never fails the form save when starting the trial throws', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'draft', 'properties' => [trialSignatureField()]]);

    $this->mock(PlanTrialService::class, function ($mock) {
        $mock->shouldReceive('startForForm')->andThrow(new RuntimeException('trial store unavailable'));
    });

    $payload = (new FormResource($form))->toArray(request());
    $payload['visibility'] = 'public';
    $this->putJson(route('open.forms.update', $form), $payload, ['If-Match' => $payload['etag']])
        ->assertSuccessful();

    expect($form->fresh()->visibility)->toBe('public')
        ->and(trialOfferFor($user))->toBeNull();
});

it('reads each start mode, and an unknown one as the offer', function (?string $configured, string $mode, bool $startsOnPublish, bool $offered) {
    config(['formy.plan_trial.start' => $configured]);

    expect(PlanTrialService::startMode())->toBe($mode)
        ->and(PlanTrialService::startsOnPublish())->toBe($startsOnPublish)
        ->and(PlanTrialService::offered())->toBe($offered);
})->with([
    'hybrid' => ['hybrid', 'hybrid', true, true],
    'auto' => ['auto', 'auto', true, false],
    'offer' => ['offer', 'offer', false, true],
    'unknown' => ['always', 'offer', false, true],
    'unset' => [null, 'offer', false, true],
]);

it('records an automatic start apart from an accepted offer, and emails the owner once', function (string $mode) {
    config(['formy.plan_trial.start' => $mode, 'audit.categories.billing' => true]);
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);

    $form = $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialSignatureField()]]);
    // A second signature form, and a save of the first, start nothing more.
    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialSignatureField()]]);
    $form->title = 'Renamed';
    $form->save();

    expect(ProGrantOffer::where('user_id', $user->id)->where('source', ProGrantOffer::SOURCE_TRIAL)->count())->toBe(1);
    Mail::assertSent(PlanTrialStartedEmail::class, 1);
    Mail::assertSent(PlanTrialStartedEmail::class, fn ($mail) => $mail->hasTo($user->email) && $mail->accepted === false);

    $audit = \App\Models\AdminAuditLog::where('action', 'plan.trial_started')->sole();
    expect($audit->actor_id)->toBeNull()
        ->and($audit->meta['trigger'])->toBe('form_published')
        ->and($audit->meta['surface'])->toBe(PlanTrialService::SURFACE_PUBLISH)
        ->and($audit->meta['mode'])->toBe($mode)
        ->and((int) $audit->meta['form_id'])->toBe((int) $form->id);
})->with(['hybrid', 'auto']);

it('starts nothing on publish in offer mode', function () {
    config(['formy.plan_trial.start' => 'offer']);
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);

    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialSignatureField()]]);

    expect(trialOfferFor($user))->toBeNull();
    Mail::assertNotSent(PlanTrialStartedEmail::class);
});

function publishThroughEditor($test, $form, string $token): void
{
    $payload = (new FormResource($form))->toArray(request());
    $payload['visibility'] = 'public';
    $test->withToken($token)
        ->putJson(route('open.forms.update', $form), $payload, ['If-Match' => $payload['etag']])
        ->assertSuccessful();
}

it('leaves the trial alone when staff publish a signature form while impersonating the account', function (array $claims) {
    Queue::fake([CallQueuedListener::class, StartPlanTrial::class]);
    $staff = $this->createUser();
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'draft', 'properties' => [trialSignatureField()]]);
    expect($user->plan_trial_offer['has_signature_form'])->toBeFalse();

    $token = auth('api')->claims($claims + ['impersonator_id' => $staff->id])->login($user);
    publishThroughEditor($this, $form, $token);

    expect($form->fresh()->visibility)->toBe('public');
    Queue::assertNotPushed(StartPlanTrial::class);
    expect(trialOfferFor($user))->toBeNull();
    Mail::assertNotSent(PlanTrialStartedEmail::class);
    // The offer still learns about the form, as for any publish.
    expect($user->fresh()->plan_trial_offer['has_signature_form'])->toBeTrue();
})->with([
    'a moderator' => [['impersonating' => true]],
    'an admin' => [['admin_impersonating' => true]],
]);

it('starts the trial when the owner publishes with their own token', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'draft', 'properties' => [trialSignatureField()]]);

    publishThroughEditor($this, $form, auth('api')->login($user));

    expect(trialOfferFor($user))->not->toBeNull();
    Mail::assertSent(PlanTrialStartedEmail::class, 1);
});

it('does not start the trial for the Fireberry starter forms made at connect', function () {
    Queue::fake([CallQueuedListener::class, StartPlanTrial::class]);
    config(['fireberry.enabled' => true]);
    $user = $this->createUser(['email_verified_at' => now()]);
    $workspace = $this->createUserWorkspace($user);
    $connection = PartnerConnection::query()->create([
        'partner' => 'fireberry', 'external_org_id' => '6faa241f-590b-47d8-bff9-9f61076c8ee2',
        'workspace_id' => $workspace->id, 'owner_user_id' => $user->id, 'status' => 'verified',
        'session_version' => 1, 'test_completions' => 0,
    ]);
    expect($user->plan_trial_offer['has_signature_form'])->toBeFalse();

    FireberryProvisioner::make()->ensureStarterTemplates($connection, $user, $workspace);

    $starters = Form::query()->where('workspace_id', $workspace->id)->get();
    expect($starters)->toHaveCount(3)
        ->and($starters->every(fn (Form $form) => $form->visibility === 'public' && collect($form->properties)->contains('type', 'signature')))->toBeTrue();
    Queue::assertNotPushed(StartPlanTrial::class);
    expect(trialOfferFor($user))->toBeNull()
        ->and(PlanTrialService::publishStartHeld())->toBeFalse();
    Mail::assertNotSent(PlanTrialStartedEmail::class);
    expect($user->fresh()->plan_trial_offer['has_signature_form'])->toBeTrue();

    // The owner's own signature form afterwards still starts it.
    Queue::fake([CallQueuedListener::class]);
    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialSignatureField()]]);
    expect(trialOfferFor($user))->not->toBeNull();
    Mail::assertSent(PlanTrialStartedEmail::class, 1);
});

it('does not start a second trial on publish for an account that accepted the offer', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['visibility' => 'draft', 'properties' => [trialTextField()]]);
    $this->postJson('/plan-trial/start', ['surface' => 'plan_gate'])->assertCreated();
    $user->flushCache();

    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialSignatureField()]]);

    expect(ProGrantOffer::where('user_id', $user->id)->where('source', ProGrantOffer::SOURCE_TRIAL)->count())->toBe(1);
    Mail::assertSent(PlanTrialStartedEmail::class, 1);
});

it('words the reminder and the ended email as a trial', function () {
    $user = $this->createUser(['name' => 'נועה כהן']);
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialSignatureField()]]);

    Carbon::setTestNow(Carbon::now()->addDays(12));
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();
    Mail::assertSent(ProGrantExpiringSoonEmail::class, fn ($mail) => $mail->hasTo($user->email) && $mail->copy === 'plan_trial_expiring_soon');

    Carbon::setTestNow(Carbon::now()->addDays(3));
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();
    Mail::assertSent(ProGrantEndedEmail::class, fn ($mail) => $mail->hasTo($user->email) && $mail->copy === 'plan_trial_ended');

    $user->flushCache();
    expect($user->fresh()->plan_tier)->toBe('free');
    Carbon::setTestNow();
});

it('shows what the trial was used for and opens checkout for the plan that covers it', function (int $signed, string $expected) {
    $user = $this->createUser(['name' => 'נועה כהן']);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialSignatureField()]]);

    Carbon::setTestNow(Carbon::now()->addDays(5));
    for ($i = 0; $i < $signed; $i++) {
        \App\Models\Forms\FormSubmission::forceCreate(['form_id' => $form->id, 'status' => 'completed', 'is_signed' => true, 'data' => []]);
    }
    \App\Models\Forms\FormSubmission::forceCreate(['form_id' => $form->id, 'status' => 'completed', 'is_signed' => false, 'data' => []]);
    // A draft that already holds a drawn signature is neither a response nor a document yet.
    \App\Models\Forms\FormSubmission::forceCreate(['form_id' => $form->id, 'status' => 'partial', 'is_signed' => true, 'data' => []]);

    Carbon::setTestNow(Carbon::now()->addDays(7));
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();

    Mail::assertSent(ProGrantExpiringSoonEmail::class, function ($mail) use ($signed, $expected) {
        $html = $mail->render();

        return $mail->trialSummary['signed'] === $signed
            && $mail->trialSummary['responses'] === $signed + 1
            && $mail->trialSummary['checkout_tier'] === $expected
            && str_contains($mail->trialSummary['checkout_url'], "/redirect/checkout?plan={$expected}&source_surface=email&gate=trial_email")
            && str_contains($html, 'מסמכים חתומים: '.$signed)
            && str_contains($html, 'לשימוש כזה מתאים מסלול '.PlanPolicy::tierLabel($expected, 'he'))
            && str_contains($html, 'מעבר למנוי '.PlanPolicy::tierLabel($expected, 'he'))
            && ! str_contains($html, 'אם תרצו להמשיך')
            && str_contains($html, 'במסלול החינמי כלולים 5 מסמכים חתומים בחודש')
            && str_contains($html, 'לא יוכל לחתום עליהם עד החודש הבא');
    });

    Carbon::setTestNow(Carbon::now()->addDays(3));
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();
    Mail::assertSent(ProGrantEndedEmail::class, fn ($mail) => ($mail->trialSummary['checkout_tier'] ?? null) === $expected);
    Carbon::setTestNow();
})->with([
    'light use fits Lite' => [3, 'lite'],
    'heavy use needs Basic' => [40, 'basic'],
    'beyond every allowance is offered the largest plan' => [260, 'pro'],
]);

it('recommends a plan that keeps the account\'s teammates', function () {
    $user = $this->createUser(['name' => 'נועה כהן']);
    $workspace = $this->createUserWorkspace($user);
    $workspace->users()->attach($this->createUser()->id, ['role' => 'user']);
    $form = $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialSignatureField()]]);

    Carbon::setTestNow(Carbon::now()->addDays(5));
    for ($i = 0; $i < 3; $i++) {
        \App\Models\Forms\FormSubmission::forceCreate(['form_id' => $form->id, 'status' => 'completed', 'is_signed' => true, 'data' => []]);
    }
    Carbon::setTestNow(Carbon::now()->addDays(7));
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();

    Mail::assertSent(ProGrantExpiringSoonEmail::class, fn ($mail) => $mail->trialSummary['checkout_tier'] === 'basic');
    Carbon::setTestNow();
});

it('keeps the plain ending when the trial was not used at all', function () {
    $user = $this->createUser(['name' => 'נועה כהן']);
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialSignatureField()]]);

    Carbon::setTestNow(Carbon::now()->addDays(12));
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();

    Mail::assertSent(ProGrantExpiringSoonEmail::class, function ($mail) {
        $html = $mail->render();

        return $mail->trialSummary === null
            && ! str_contains($html, 'מסמכים חתומים: 0')
            && str_contains($html, 'צפייה במסלולים');
    });
    Carbon::setTestNow();
});

it('does not tell an account its trial is ending when something else supplies the plan', function () {
    $user = $this->createUser(['name' => 'נועה כהן']);
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialSignatureField()]]);
    $user->subscriptions()->create(['type' => 'enterprise', 'paddle_id' => 'sub_' . Str::lower(Str::random(26)), 'status' => 'active']);
    $user->flushCache();

    Carbon::setTestNow(Carbon::now()->addDays(12));
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();
    Carbon::setTestNow(Carbon::now()->addDays(3));
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();

    Mail::assertNotSent(ProGrantExpiringSoonEmail::class);
    Mail::assertNotSent(ProGrantEndedEmail::class);
    Carbon::setTestNow();
});

it('starts the free month over when the trial ends, so the trial\'s signatures do not turn signers away', function () {
    Carbon::setTestNow(Carbon::now()->startOfMonth()->addDay()->setTime(9, 0));
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialSignatureField()]]);
    expect(trialOfferFor($user))->not->toBeNull();
    for ($i = 0; $i < 12; $i++) {
        \App\Models\Forms\FormSubmission::forceCreate(['form_id' => $form->id, 'status' => 'completed', 'is_signed' => true, 'data' => []]);
    }

    Carbon::setTestNow(Carbon::now()->addDays(15));
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();
    $user->flushCache();
    $fresh = \App\Models\Workspace::find($workspace->id);

    expect(User::find($user->id)->plan_tier)->toBe('free')
        ->and(PlanPolicy::signedSubmissionsUsed($fresh))->toBe(0)
        ->and(PlanPolicy::signedSubmissionsWindowStart($fresh)->equalTo(trialOfferFor($user)->access_ends_at))->toBeTrue();

    // A Free account that never had a trial still counts the calendar month.
    $other = $this->createUserWorkspace($this->createUser());
    expect(PlanPolicy::signedSubmissionsWindowStart($other)->equalTo(Carbon::now()->startOfMonth()))->toBeTrue();
    Carbon::setTestNow();
});

it('keeps a staff gift worded as a gift', function () {
    $user = $this->createUser();
    app(AdminSubscriptionService::class)->grantTier($user, 'basic', GrantDuration::days(14));
    ProGrantOffer::create([
        'user_id' => $user->id, 'tier' => 'basic', 'number_of_days' => 14, 'duration_amount' => 14,
        'duration_unit' => 'day', 'token' => ProGrantOffer::generateToken(), 'status' => ProGrantOffer::STATUS_ACCEPTED,
        'offer_expires_at' => Carbon::now(), 'accepted_at' => Carbon::now(),
        'access_ends_at' => Carbon::now()->addDays(14), 'subscription_id' => $user->subscriptions()->first()->id,
    ]);

    Carbon::setTestNow(Carbon::now()->addDays(12));
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();

    Mail::assertSent(ProGrantExpiringSoonEmail::class, fn ($mail) => $mail->copy === 'plan_grant_expiring_soon');
    $user->flushCache();
    expect($user->fresh()->active_plan_grant['source'])->toBe('admin');
    Carbon::setTestNow();
});

it('lets a user on the trial start a checkout instead of calling them subscribed', function () {
    config(['pricing.test.basic.pricing.yearly' => 'pri_test_basic_yearly']);
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialSignatureField()]]);
    expect($user->fresh()->hasActiveDefaultSubscription())->toBeTrue()
        ->and($user->fresh()->hasActivePaidDefaultSubscription())->toBeFalse();
    $this->actingAsUser($user);

    // Paddle is unreachable here; what matters is that the guard let the
    // trial user through to it rather than answering "already subscribed".
    Http::fake(['*/customers' => Http::response(['error' => ['type' => 'request_error', 'code' => 'forbidden', 'detail' => 'Forbidden.']], 403)]);

    $response = $this->postJson(route('subscription.checkout-bootstrap', [
        'subscription' => 'basic',
        'plan' => 'yearly',
    ]));

    expect($response->json('message'))->not->toBe('You already have an active subscription.');
    expect($response->status())->toBe(502);
});

it('ends the trial quietly once the customer subscribes through Paddle', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialSignatureField()]]);
    $offer = trialOfferFor($user);

    $paid = $user->subscriptions()->create([
        'type' => 'default', 'paddle_id' => 'sub_' . Str::lower(Str::random(26)), 'status' => 'active',
    ]);
    app(AdminSubscriptionService::class)->endGrantsSupersededBy($paid);

    expect($offer->fresh()->status)->toBe(ProGrantOffer::STATUS_ENDED)
        ->and(app(AdminSubscriptionService::class)->activeManualGrant($user))->toBeNull();

    // The lifecycle command must not tell a paying customer their trial ended.
    Carbon::setTestNow(Carbon::now()->addDays(15));
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();
    Mail::assertNotSent(ProGrantEndedEmail::class);
    Mail::assertNotSent(ProGrantExpiringSoonEmail::class);
    Carbon::setTestNow();
});

it('leaves a grant alone when the new subscription is itself a grant', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialSignatureField()]]);
    $grant = app(AdminSubscriptionService::class)->activeManualGrant($user);

    expect(app(AdminSubscriptionService::class)->endGrantsSupersededBy($grant))->toBe(0);

    expect(trialOfferFor($user)->fresh()->status)->toBe(ProGrantOffer::STATUS_ACCEPTED);
});

it('shows Formy branding again on public forms once the trial ends', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialSignatureField()]]);
    // During the trial the owner removes the badge, as Basic allows.
    \Illuminate\Support\Facades\DB::table('forms')->where('id', $form->id)->update(['no_branding' => true]);
    $user->flushCache();

    $this->getJson(route('forms.show', $form->slug))->assertOk()->assertJsonPath('no_branding', true);

    Carbon::setTestNow(Carbon::now()->addDays(15));
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();
    $user->flushCache();

    // The stored choice is kept for when they subscribe, but a Free form shows the badge.
    expect($form->fresh()->no_branding)->toBeTrue();
    $this->getJson(route('forms.show', $form->slug))->assertOk()->assertJsonPath('no_branding', false);
    Carbon::setTestNow();
});

it('withholds bulk send and SMS during the trial, and opens them once the owner pays', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialSignatureField()]]);
    $user->flushCache();
    $trialWorkspace = \App\Models\Workspace::find($workspace->id);

    expect(PlanPolicy::tierForWorkspace($trialWorkspace))->toBe('basic')
        ->and(PlanPolicy::workspaceHasFeature($trialWorkspace, 'file_upload'))->toBeTrue()
        ->and(PlanPolicy::workspaceHasFeature($trialWorkspace, 'remove_branding'))->toBeTrue()
        ->and(PlanPolicy::workspaceHasFeature($trialWorkspace, 'bulk_send'))->toBeFalse()
        ->and(PlanPolicy::workspaceHasFeature($trialWorkspace, 'phone_delivery'))->toBeFalse()
        ->and(PlanPolicy::workspaceFeatures($trialWorkspace)['bulk_send'])->toBeFalse()
        ->and(PlanPolicy::workspaceLimit($trialWorkspace, 'messaging_credits_per_month'))->toBe(0)
        ->and(PlanPolicy::workspaceLimits($trialWorkspace)['messaging_credits_per_month'])->toBe(0)
        ->and(PlanPolicy::workspaceLimit($trialWorkspace, 'signed_submissions_limit'))->toBe(150);
    expect(fn () => PlanPolicy::assertCanUseBulkSend($trialWorkspace))->toThrow(\App\Exceptions\PlanLimitException::class);

    // Paying ends the trial, and with it the restriction.
    $paid = $user->subscriptions()->create(['type' => 'default', 'paddle_id' => 'sub_' . Str::lower(Str::random(26)), 'status' => 'active']);
    $paid->items()->create(['product_id' => config('pricing.test.basic.product_id') ?: 'pro_basic_test', 'price_id' => 'pri_basic_test', 'status' => 'active', 'quantity' => 1]);
    app(AdminSubscriptionService::class)->endGrantsSupersededBy($paid);
    $user->flushCache();

    expect(PlanPolicy::workspaceHasFeature(\App\Models\Workspace::find($workspace->id), 'bulk_send'))->toBeTrue();
});

it('keeps a trial account under full new-account spam screening', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialSignatureField()]]);
    $user->flushCache();
    $fresh = User::find($user->id);

    expect($fresh->is_subscribed)->toBeTrue()
        ->and($fresh->isOnPlanTrial())->toBeTrue();

    $service = app(\App\Service\Forms\FormSpamService::class);
    $risky = new ReflectionMethod(\App\Service\Forms\FormSpamService::class, 'isRiskyUser');
    $risky->setAccessible(true);
    expect($risky->invoke($service, $fresh))->toBeTrue();
});

it('does not tell the AI spam check that a trial account is a subscriber', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialSignatureField()]]);
    $user->flushCache();
    $form = \App\Models\Forms\Form::with('creator')->find($form->id);
    $integration = \App\Models\Integration\FormIntegration::create([
        'form_id' => $form->id, 'integration_id' => 'email', 'status' => 'active',
        'data' => ['subject' => 'Thanks', 'email_content' => 'Hello', 'send_to' => 'owner@example.test'],
    ]);

    $prompts = [
        new \App\Service\AI\Prompts\Form\CheckSpamFormPrompt($form),
        new \App\Service\AI\Prompts\Integration\CheckSpamEmailIntegrationPrompt($form, $integration),
    ];
    foreach ($prompts as $prompt) {
        $build = new ReflectionMethod($prompt, 'buildPrompt');
        $build->setAccessible(true);
        expect($build->invoke($prompt))->toContain('User is subscribed: no');
    }

    // A staff gift is a deliberate grant to someone staff know: still "yes".
    $gifted = $this->createUser();
    $giftedWorkspace = $this->createUserWorkspace($gifted);
    app(AdminSubscriptionService::class)->grantTier($gifted, 'basic', GrantDuration::days(14));
    $gifted->flushCache();
    $giftedForm = \App\Models\Forms\Form::with('creator')->find($this->createForm($gifted, $giftedWorkspace)->id);
    $prompt = new \App\Service\AI\Prompts\Form\CheckSpamFormPrompt($giftedForm);
    $build = new ReflectionMethod($prompt, 'buildPrompt');
    $build->setAccessible(true);
    expect($build->invoke($prompt))->toContain('User is subscribed: yes');
});

it('keeps bulk send and SMS withheld past the trial date until the grant itself ends', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialSignatureField()]]);
    $offer = trialOfferFor($user);

    // The grant is ended by the lifecycle command, not by the clock. Between
    // the two, the account is still on the trial's plan, so still on its terms.
    Carbon::setTestNow($offer->access_ends_at->copy()->addMinute());
    $user->flushCache();
    $trialWorkspace = \App\Models\Workspace::find($workspace->id);
    expect(PlanPolicy::tierForWorkspace($trialWorkspace))->toBe('basic')
        ->and(User::find($user->id)->isOnPlanTrial())->toBeTrue()
        ->and(PlanPolicy::workspaceHasFeature($trialWorkspace, 'bulk_send'))->toBeFalse()
        ->and(PlanPolicy::workspaceHasFeature($trialWorkspace, 'phone_delivery'))->toBeFalse()
        ->and(PlanPolicy::workspaceLimit($trialWorkspace, 'messaging_credits_per_month'))->toBe(0);

    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();
    $user->flushCache();
    expect(User::find($user->id)->plan_tier)->toBe('free')
        ->and(User::find($user->id)->isOnPlanTrial())->toBeFalse();
    Carbon::setTestNow();
});

it('ends grants hourly, so a trial ends within the hour its access does', function () {
    $event = collect(app(\Illuminate\Console\Scheduling\Schedule::class)->events())
        ->first(fn ($event) => str_contains((string) $event->command, 'subscriptions:process-pro-grants'));

    expect($event)->not->toBeNull()
        ->and($event->expression)->toBe('0 * * * *');
});

it('gives a teammate who pays what they paid for, in a workspace on someone else\'s trial', function (string $teammateTier, bool $restricted, int $credits, array $withheld) {
    config(['pricing.test.lite.product_id' => 'prod_test_lite', 'pricing.test.basic.product_id' => 'prod_test_basic']);
    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);
    $this->createForm($owner, $workspace, ['visibility' => 'public', 'properties' => [trialSignatureField()]]);

    $teammate = $this->createUser();
    $workspace->users()->attach($teammate->id, ['role' => 'admin']);
    $paid = $teammate->subscriptions()->create(['type' => 'default', 'paddle_id' => 'sub_' . Str::lower(Str::random(26)), 'status' => 'active']);
    $paid->items()->create(['product_id' => "prod_test_$teammateTier", 'price_id' => "pri_test_$teammateTier", 'status' => 'active', 'quantity' => 1]);
    $owner->flushCache();
    $teammate->flushCache();

    $shared = \App\Models\Workspace::find($workspace->id);
    expect(PlanPolicy::tierForWorkspace($shared))->toBe('basic')
        ->and(PlanPolicy::workspaceOnTrial($shared))->toBe($restricted)
        ->and(PlanPolicy::workspaceHasFeature($shared, 'bulk_send'))->toBeTrue()
        ->and(PlanPolicy::workspaceHasFeature($shared, 'phone_delivery'))->toBeTrue()
        ->and(PlanPolicy::workspaceFeatures($shared)['bulk_send'])->toBeTrue()
        ->and(PlanPolicy::workspaceLimit($shared, 'messaging_credits_per_month'))->toBe($credits)
        ->and(PlanPolicy::workspaceLimits($shared)['messaging_credits_per_month'])->toBe($credits)
        ->and(PlanPolicy::trialWithheldFeatures($shared))->toBe($withheld);
})->with([
    // Lite is below the trial's Basic: the workspace stays Basic, and the
    // withheld features and credits come from the teammate's Lite, which
    // has no team invites.
    'a lower plan' => ['lite', true, 25, ['team_invites']],
    // A paid plan that matches the trial supplies the workspace outright.
    'the same plan' => ['basic', false, 150, []],
]);

it('lifts the restriction and keeps quiet about the trial when staff gift a plan during it', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialSignatureField()]]);
    $trial = trialOfferFor($user);

    $grants = app(AdminSubscriptionService::class);
    $grants->acceptOffer($grants->createOffer($user, 'pro', GrantDuration::days(30)));
    $user->flushCache();
    $fresh = User::find($user->id);
    $gifted = \App\Models\Workspace::find($workspace->id);

    expect($fresh->plan_tier)->toBe('pro')
        ->and($fresh->isOnPlanTrial())->toBeFalse()
        ->and($fresh->active_plan_grant['source'])->toBe('admin')
        ->and(PlanPolicy::workspaceHasFeature($gifted, 'bulk_send'))->toBeTrue()
        ->and(PlanPolicy::workspaceLimit($gifted, 'messaging_credits_per_month'))->toBe(500)
        ->and(PlanPolicy::trialWithheldFeatures($gifted))->toBe([]);

    // The trial's own reminder and ended emails would announce an end that is
    // no longer coming.
    Carbon::setTestNow(Carbon::now()->addDays(12));
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();
    Carbon::setTestNow(Carbon::now()->addDays(3));
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();

    Mail::assertNotSent(ProGrantExpiringSoonEmail::class);
    Mail::assertNotSent(ProGrantEndedEmail::class);
    expect($trial->fresh()->status)->toBe(ProGrantOffer::STATUS_ENDED);
    $user->flushCache();
    expect(User::find($user->id)->plan_tier)->toBe('pro');
    Carbon::setTestNow();
});

it('treats a gift offered before the trial and accepted during it as the gift', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $grants = app(AdminSubscriptionService::class);
    // Offers stay open for days: this one predates the trial, so its id is lower.
    $gift = $grants->createOffer($user, 'pro', GrantDuration::days(30));
    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialSignatureField()]]);
    expect(trialOfferFor($user)->id)->toBeGreaterThan($gift->id);

    Carbon::setTestNow(Carbon::now()->addHour());
    $grants->acceptOffer($gift);
    $user->flushCache();
    $fresh = User::find($user->id);
    $gifted = \App\Models\Workspace::find($workspace->id);

    expect($fresh->plan_tier)->toBe('pro')
        ->and($fresh->isOnPlanTrial())->toBeFalse()
        ->and($fresh->active_plan_grant['source'])->toBe('admin')
        ->and(PlanPolicy::workspaceHasFeature($gifted, 'bulk_send'))->toBeTrue()
        ->and(PlanPolicy::trialWithheldFeatures($gifted))->toBe([]);
    Carbon::setTestNow();
});

it('stops calling the grant a trial once staff extend it without an offer', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialSignatureField()]]);

    // What `pro-grant:activate` does when there is no pending offer.
    app(AdminSubscriptionService::class)->grantTier($user, 'basic', GrantDuration::days(30));
    $user->flushCache();
    $fresh = User::find($user->id);

    expect($fresh->plan_tier)->toBe('basic')
        ->and($fresh->isOnPlanTrial())->toBeFalse()
        ->and($fresh->active_plan_grant['source'])->toBe('admin')
        ->and(PlanPolicy::workspaceHasFeature(\App\Models\Workspace::find($workspace->id), 'phone_delivery'))->toBeTrue();
});

it('lifts the restriction when an enterprise contract supplies the plan', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialSignatureField()]]);
    $user->subscriptions()->create(['type' => 'enterprise', 'paddle_id' => 'sub_' . Str::lower(Str::random(26)), 'status' => 'active']);
    $user->flushCache();

    expect(User::find($user->id)->plan_tier)->toBe('enterprise')
        ->and(User::find($user->id)->isOnPlanTrial())->toBeFalse()
        ->and(PlanPolicy::workspaceHasFeature(\App\Models\Workspace::find($workspace->id), 'bulk_send'))->toBeTrue();
});

it('tells the app which features the trial is holding back', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialSignatureField()]]);
    $user->flushCache();

    $payload = collect($this->getJson(route('open.workspaces.index'))->assertOk()->json())
        ->firstWhere('id', $workspace->id);

    expect($payload['plan_tier'])->toBe('basic')
        ->and($payload['plan_trial_withheld_features'])->toBe(['bulk_send', 'phone_delivery', 'team_invites'])
        ->and($payload['features']['bulk_send'])->toBeFalse()
        ->and($payload['features']['team_invites'])->toBeFalse()
        ->and($payload['limits']['messaging_credits_per_month'])->toBe(0);

    $other = $this->createUserWorkspace($this->createUser());
    expect(PlanPolicy::trialWithheldFeatures($other))->toBe([]);
});

it('does not rewrite the owner\'s forms when a trial or gift starts', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $other = $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [trialTextField()], 'no_branding' => false]);
    $revision = $other->fresh()->definition_revision;
    $updatedAt = $other->fresh()->updated_at;

    $grant = app(AdminSubscriptionService::class)->grantTier($user, 'basic', GrantDuration::days(14));
    (new HandleSubscriptionCreated())->handle(new SubscriptionCreated($grant));

    // A respondent mid-fill on this form must not be turned away by a
    // revision the owner never made.
    expect($other->fresh()->definition_revision)->toBe($revision)
        ->and($other->fresh()->updated_at->equalTo($updatedAt))->toBeTrue()
        ->and($other->fresh()->no_branding)->toBeFalse();
});

it('renders the trial emails with real copy in Hebrew', function () {
    app()->setLocale('he');
    $user = User::factory()->create(['name' => 'רות לוי']);
    $plan = PlanPolicy::tierLabel('basic');

    $started = (new PlanTrialStartedEmail($user, Carbon::now()->addDays(14), 14, 'https://formy.test/pricing', 'basic'))->render();
    $reminder = (new ProGrantExpiringSoonEmail($user, Carbon::now()->addDays(3), 3, 'https://formy.test/pricing', 'basic', true))->render();
    $ended = (new ProGrantEndedEmail($user, 'https://formy.test/pricing', 'basic', true))->render();

    $acceptedMail = new PlanTrialStartedEmail($user, Carbon::now()->addDays(14), 14, 'https://formy.test/pricing', 'basic', true);
    $accepted = $acceptedMail->render();

    foreach ([$started, $reminder, $ended, $accepted] as $html) {
        expect($html)->toContain($plan)
            ->not->toContain(':plan')
            ->not->toContain(':days')
            ->not->toContain(':count')
            ->not->toContain('messages.mail.');
    }
    expect($started)->toContain('14')->toContain('רות')
        // What returning to Free costs, said before it happens.
        ->toContain('5 מסמכים חתומים בחודש')
        ->toContain('הטפסים לא יקבלו חתימות חדשות עד החודש הבא');
    expect($reminder)->toContain('תקופת הניסיון')->toContain('לא יוכל לחתום עליהם עד החודש הבא');
    expect($ended)->toContain('תקופת הניסיון')
        ->toContain('והספירה התחילה מחדש כשתקופת הניסיון הסתיימה')
        ->toContain('לא יוכל לחתום עליהם עד החודש הבא');
    // An accepted trial is confirmed, not announced as a surprise.
    expect($acceptedMail->subject)->toContain('התחילה')
        ->and($accepted)->toContain('התחלתם')->not->toContain('פתחנו לכם');
});
