<?php

use App\Mail\PlanTrialStartedEmail;
use App\Mail\SignatureQuotaWarningMail;
use App\Mail\SignerBlockedByQuotaMail;
use App\Models\AdminAuditLog;
use App\Models\Billing\ProGrantOffer;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Service\Billing\BillingSource;
use App\Service\Billing\TrialHistory;
use App\Service\Plans\PlanPolicy;
use Illuminate\Events\CallQueuedListener;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;

/**
 * The signature-form trial as an offer: publishing a form that collects
 * signatures grants nothing, the app and the quota emails offer the trial,
 * and the owner starts it (or sets it aside) themselves. Also the in-app
 * "ending soon" and "ended" signals that follow it.
 */
beforeEach(function () {
    config([
        'formy.plan_trial.enabled' => true,
        'formy.plan_trial.tier' => 'basic',
        'formy.plan_trial.days' => 14,
        'formy.plan_trial.start' => 'offer',
        'formy.pricing_enabled' => true,
        'audit.categories.billing' => true,
        // See PlanTrialTest: the send window is covered in PlanTrialEmailWindowTest.
        'email.send_window.categories' => [],
    ]);
    Mail::fake();
    Cache::flush();
    // See PlanTrialTest: the subscription listener stays where production runs it.
    Queue::fake([CallQueuedListener::class]);
});

function offerSignatureField(): array
{
    return ['id' => 'sig_1', 'name' => 'חתימה', 'type' => 'signature', 'required' => true, 'hidden' => false];
}

function offerTrialRow(User $user): ?ProGrantOffer
{
    return ProGrantOffer::where('user_id', $user->id)->where('source', ProGrantOffer::SOURCE_TRIAL)->first();
}

function signedSubmissions($form, int $count): void
{
    for ($i = 0; $i < $count; $i++) {
        FormSubmission::forceCreate(['form_id' => $form->id, 'status' => 'completed', 'is_signed' => true, 'data' => []]);
    }
}

it('offers the trial on publish instead of starting it', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [offerSignatureField()]]);

    expect(offerTrialRow($user))->toBeNull();
    Mail::assertNotSent(PlanTrialStartedEmail::class);

    $offer = $this->getJson('/user')->assertOk()->json('plan_trial_offer');

    expect($offer['eligible'])->toBeTrue()
        ->and($offer['tier'])->toBe('basic')
        ->and($offer['days'])->toBe(14)
        ->and($offer['has_signature_form'])->toBeTrue()
        ->and($offer['dismissed_at'])->toBeNull()
        ->and(Carbon::parse($offer['ends_at_if_started'])->isSameDay(Carbon::now()->addDays(14)))->toBeTrue()
        // Bulk send, SMS and teammates stay paid-only during the trial.
        ->and($offer['withheld'])->toBe(array_values(array_filter(
            PlanPolicy::TRIAL_WITHHELD_FEATURES,
            fn ($feature) => PlanPolicy::feature('basic', $feature),
        )));

    // Read from config/plans.php, so the copy follows the plans.
    expect(collect($offer['reasons'])->firstWhere('key', 'signed_submissions_limit'))->toBe([
        'key' => 'signed_submissions_limit',
        'free' => PlanPolicy::limit('free', 'signed_submissions_limit'),
        'trial' => PlanPolicy::limit('basic', 'signed_submissions_limit'),
    ]);
    expect(collect($offer['reasons'])->pluck('key')->all())->toBe(['signed_submissions_limit', 'file_upload', 'remove_branding']);
});

it('says when there is no signature form to offer it for yet', function () {
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);

    expect($this->getJson('/user')->json('plan_trial_offer.has_signature_form'))->toBeFalse()
        ->and($this->getJson('/user')->json('plan_trial_offer.has_form'))->toBeFalse();
});

it('knows about a first form at once, so the first plan wall can offer the trial', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    expect($this->getJson('/user')->json('plan_trial_offer.has_form'))->toBeFalse();

    // A draft without a signature field: the share page and the sidebar stay
    // quiet, and a plan wall may offer it.
    $this->createForm($user, $workspace, ['visibility' => 'draft', 'properties' => []]);

    $offer = $this->getJson('/user')->json('plan_trial_offer');
    expect($offer['has_form'])->toBeTrue()
        ->and($offer['has_signature_form'])->toBeFalse();
});

it('offers nothing to staff, to paying accounts, after a trial, or when the trial runs on publish', function (string $case) {
    $user = match ($case) {
        'staff' => tap($this->createUser(['email' => 'boss@example.com']), fn () => config(['opnform.admin_emails' => ['boss@example.com']])),
        'paying' => $this->createUserOnTier('basic'),
        default => $this->createUser(),
    };
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [offerSignatureField()]]);

    if ($case === 'used') {
        $this->actingAs($user, 'api');
        $this->postJson('/plan-trial/start')->assertCreated();
        $user->flushCache();
        $this->travel(15)->days();
        $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();
    }
    if ($case === 'auto') {
        config(['formy.plan_trial.start' => 'auto']);
    }
    if ($case === 'off') {
        config(['formy.plan_trial.enabled' => false]);
    }

    $user->flushCache();
    expect($user->fresh()->plan_trial_offer)->toBeNull();
})->with(['staff', 'paying', 'used', 'auto', 'off']);

it('keeps offering the trial at the plan walls in hybrid mode, where a signature form starts it', function () {
    config(['formy.plan_trial.start' => 'hybrid']);
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [['id' => 'txt_1', 'name' => 'שם', 'type' => 'text', 'required' => false, 'hidden' => false]]]);

    $offer = $this->getJson('/user')->assertOk()->json('plan_trial_offer');
    expect($offer['eligible'])->toBeTrue()
        ->and($offer['has_form'])->toBeTrue()
        ->and($offer['has_signature_form'])->toBeFalse()
        ->and($offer['starts_on_publish'])->toBeTrue()
        ->and(PlanPolicy::publicMatrix()['plan_trial'])->not->toBeNull();

    $this->postJson('/plan-trial/start', ['surface' => 'plan_gate'])->assertCreated();

    $audit = AdminAuditLog::query()->where('action', 'plan.trial_started')->sole();
    expect($audit->meta['trigger'])->toBe('offer_accepted')
        ->and($audit->meta['surface'])->toBe('plan_gate');
    Mail::assertSent(PlanTrialStartedEmail::class, 1);
});

it('tells the app that publishing starts nothing in offer mode', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['visibility' => 'draft', 'properties' => []]);

    expect($this->getJson('/user')->json('plan_trial_offer.starts_on_publish'))->toBeFalse();
});

it('starts the trial when the owner accepts it, as their own act', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [offerSignatureField()]]);

    $response = $this->postJson('/plan-trial/start', ['surface' => 'share_page', 'form_id' => $form->id])
        ->assertCreated()
        ->assertJsonPath('started', true)
        ->assertJsonPath('user.active_plan_grant.source', 'trial')
        ->assertJsonPath('user.active_plan_grant.tier', 'basic')
        ->assertJsonPath('user.plan_trial_offer', null);

    expect($response->json('message'))->toContain(PlanPolicy::tierLabel('basic'));

    $offer = offerTrialRow($user);
    expect($offer)->not->toBeNull()
        ->and($offer->status)->toBe(ProGrantOffer::STATUS_ACCEPTED)
        ->and($offer->tier)->toBe('basic');

    $user->flushCache();
    expect($user->fresh()->plan_tier)->toBe('basic');

    $audit = AdminAuditLog::query()->where('action', 'plan.trial_started')->sole();
    expect((int) $audit->actor_id)->toBe($user->id)
        ->and($audit->meta['trigger'])->toBe('offer_accepted')
        ->and($audit->meta['surface'])->toBe('share_page')
        ->and((int) $audit->meta['form_id'])->toBe($form->id);

    // The backoffice reads an accepted trial as the same running trial a
    // publish-time start writes, named after the form it was accepted on.
    $history = TrialHistory::present($user->fresh(), withForm: true);
    expect($history['kind'])->toBe(BillingSource::APP_TRIAL)
        ->and($history['outcome'])->toBe(TrialHistory::OUTCOME_ACTIVE)
        ->and($history['tier'])->toBe('basic')
        ->and($history['form']['id'])->toBe($form->id);

    Mail::assertSent(PlanTrialStartedEmail::class, fn ($mail) => $mail->hasTo($user->email) && $mail->accepted === true);
});

it('answers a second accept with the trial that is already on', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [offerSignatureField()]]);

    $this->postJson('/plan-trial/start', ['surface' => 'sidebar'])->assertCreated();
    $this->postJson('/plan-trial/start', ['surface' => 'sidebar'])
        ->assertOk()
        ->assertJsonPath('started', false)
        ->assertJsonPath('user.active_plan_grant.source', 'trial');

    expect(ProGrantOffer::where('user_id', $user->id)->count())->toBe(1);
    Mail::assertSent(PlanTrialStartedEmail::class, 1);
});

it('will not start before the account has built a form', function () {
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);

    $this->postJson('/plan-trial/start', ['surface' => 'plan_gate'])->assertStatus(422)->assertJsonStructure(['message', 'user']);

    expect(offerTrialRow($user))->toBeNull();
});

it('starts from the AI composer before the first form, since that form is about to be built', function () {
    $user = $this->actingAsUser();
    $this->createUserWorkspace($user);

    $this->postJson('/plan-trial/start', ['surface' => 'ai_create'])
        ->assertCreated()
        ->assertJsonPath('user.active_plan_grant.source', 'trial');

    $audit = AdminAuditLog::query()->where('action', 'plan.trial_started')->sole();
    expect($audit->meta['surface'])->toBe('ai_create');
});

it('starts from a plan wall for an account whose only form is a draft without signatures', function (string $surface) {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'draft', 'properties' => []]);

    $this->postJson('/plan-trial/start', ['surface' => $surface, 'form_id' => $form->id])
        ->assertCreated()
        ->assertJsonPath('user.active_plan_grant.source', 'trial');

    $audit = AdminAuditLog::query()->where('action', 'plan.trial_started')->sole();
    expect($audit->meta['surface'])->toBe($surface)
        ->and((int) $audit->meta['form_id'])->toBe($form->id);
})->with(['plan_gate', 'field_cap']);

it('does not count a form in a workspace the account only belongs to', function () {
    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);
    $this->createForm($owner, $workspace, ['visibility' => 'public', 'properties' => []]);

    $member = $this->actingAsUser();
    $workspace->users()->attach($member->id, ['role' => 'user']);

    $this->postJson('/plan-trial/start', ['surface' => 'plan_gate'])->assertStatus(422);
    expect(offerTrialRow($member))->toBeNull();
});

it('will not start for an account that is not eligible', function () {
    $user = $this->actingAsUser($this->createUserOnTier('lite'));
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [offerSignatureField()]]);

    $this->postJson('/plan-trial/start')->assertStatus(422);

    expect(offerTrialRow($user))->toBeNull();
});

it('rejects an unknown surface and an anonymous caller', function () {
    $this->postJson('/plan-trial/start')->assertUnauthorized();

    $this->actingAsUser();
    $this->postJson('/plan-trial/start', ['surface' => 'somewhere'])->assertUnprocessable()->assertJsonValidationErrors('surface');
});

it('records "not now" and keeps the trial available', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [offerSignatureField()]]);
    $this->getJson('/user')->assertJsonPath('plan_trial_offer.dismissed_at', null);

    $this->postJson('/plan-trial/offer/dismiss', ['surface' => 'share_page'])
        ->assertOk()
        ->assertJsonPath('user.plan_trial_offer.eligible', true);

    expect($this->getJson('/user')->json('plan_trial_offer.dismissed_at'))->not->toBeNull();

    $audit = AdminAuditLog::query()->where('action', 'plan.trial_offer_dismissed')->sole();
    expect((int) $audit->actor_id)->toBe($user->id)
        ->and($audit->meta['surface'])->toBe('share_page');
    expect(offerTrialRow($user))->toBeNull();

    $this->postJson('/plan-trial/start', ['surface' => 'sidebar'])->assertCreated();
});

it('says the trial is ending, with what it was used for, in the same window as the reminder', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [offerSignatureField()]]);
    $this->postJson('/plan-trial/start')->assertCreated();

    $grant = $this->getJson('/user')->json('active_plan_grant');
    expect($grant['ending_soon'])->toBeFalse()
        ->and($grant['usage'])->toBeNull()
        ->and($grant['free_signed'])->toBe(5);

    $this->travel(5)->days();
    // Eight in twelve days is twenty a month: Lite, not the Basic on trial.
    signedSubmissions($form, 8);
    $this->travel(7)->days();
    $user->flushCache();

    $grant = $this->getJson('/user')->json('active_plan_grant');
    expect($grant['ending_soon'])->toBeTrue()
        ->and($grant['usage']['signed'])->toBe(8)
        ->and($grant['usage']['free_signed'])->toBe(5)
        ->and($grant['usage']['checkout_tier'])->toBe('lite')
        ->and($grant['usage'])->not->toHaveKey('checkout_url');
});

it('tells the trial surfaces whether Free signing concerns the account, and counts its long live forms at the end', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $questions = fn (int $count) => array_map(
        fn (int $i) => ['id' => "q_{$i}", 'name' => "שאלה {$i}", 'type' => 'text', 'hidden' => false, 'required' => false],
        range(1, $count),
    );
    // A trial started at a plan wall, from a plain draft.
    $this->createForm($user, $workspace, ['visibility' => 'draft', 'properties' => $questions(3)]);
    $this->postJson('/plan-trial/start', ['surface' => 'plan_gate'])->assertCreated();

    $grant = $this->getJson('/user')->json('active_plan_grant');
    expect($grant['collects_signatures'])->toBeFalse()
        // Not counted before the last days.
        ->and($grant['long_forms'])->toBe(0)
        ->and($grant['free_fields'])->toBe(30);

    // Published on the trial: over Free's cap. A long draft and a short live
    // form are not counted.
    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => $questions(32)]);
    $this->createForm($user, $workspace, ['visibility' => 'draft', 'properties' => $questions(40)]);
    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => $questions(5)]);
    $this->travel(12)->days();
    $user->flushCache();

    $grant = $this->getJson('/user')->json('active_plan_grant');
    expect($grant['ending_soon'])->toBeTrue()
        ->and($grant['collects_signatures'])->toBeFalse()
        ->and($grant['long_forms'])->toBe(1);

    $this->travel(3)->days();
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();
    $user->flushCache();

    $ended = $this->getJson('/user')->json('plan_trial_ended');
    expect($ended['collects_signatures'])->toBeFalse()
        ->and($ended['long_forms'])->toBe(1)
        ->and($ended['free_fields'])->toBe(30);
});

it('says a signature account is one Free signing concerns', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [offerSignatureField()]]);
    $this->postJson('/plan-trial/start')->assertCreated();

    expect($this->getJson('/user')->json('active_plan_grant.collects_signatures'))->toBeTrue();
});

it('tells the owner once that the trial ended, until they close it', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [offerSignatureField()]]);
    $this->postJson('/plan-trial/start')->assertCreated();
    $this->getJson('/user')->assertJsonPath('plan_trial_ended', null);

    $this->travel(3)->days();
    signedSubmissions($form, 4);
    $this->travel(12)->days();
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();
    $user->flushCache();

    $ended = $this->getJson('/user')->assertJsonPath('active_plan_grant', null)->json('plan_trial_ended');
    expect($ended['tier'])->toBe('basic')
        ->and($ended['offer_id'])->toBe(offerTrialRow($user)->id)
        ->and($ended['free_signed'])->toBe(5)
        ->and($ended['usage']['signed'])->toBe(4);

    $this->postJson('/plan-trial/ended-notice/dismiss')
        ->assertOk()
        ->assertJsonPath('user.plan_trial_ended', null);
    $user->flushCache();
    $this->getJson('/user')->assertJsonPath('plan_trial_ended', null);
});

it('stops telling the owner the trial ended after two weeks', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $this->createForm($user, $workspace, ['visibility' => 'public', 'properties' => [offerSignatureField()]]);
    $this->postJson('/plan-trial/start')->assertCreated();

    $this->travel(15)->days();
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();
    $this->travel(15)->days();
    $user->flushCache();

    $this->getJson('/user')->assertJsonPath('plan_trial_ended', null);
});

it('offers the trial in the signer-blocked email before the upgrade', function () {
    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace, ['visibility' => 'public', 'properties' => [offerSignatureField()]]);
    signedSubmissions($form, 5);

    $payload = $this->generateFormSubmissionData($form->fresh());
    $payload['sig_1'] = \Tests\Helpers\SignatureFixtures::png();
    $this->postJson(route('forms.answer', $form->slug), $payload)->assertStatus(403);

    Mail::assertQueued(SignerBlockedByQuotaMail::class, function (SignerBlockedByQuotaMail $mail) {
        $html = $mail->render();

        return $mail->trialOffer['tier'] === 'basic'
            && str_contains($mail->trialOffer['url'], '/plan-trial?surface=signer_blocked_email')
            && str_contains($html, '/plan-trial?surface=signer_blocked_email')
            && str_contains($html, '/redirect/checkout?plan=lite');
    });
});

it('keeps the signer-blocked email as it was once the trial was used', function () {
    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace, ['visibility' => 'public', 'properties' => [offerSignatureField()]]);
    $this->actingAs($owner, 'api');
    $this->postJson('/plan-trial/start')->assertCreated();
    $this->travel(15)->days();
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();
    $owner->flushCache();
    signedSubmissions($form, 5);
    $this->app['auth']->forgetGuards();

    $payload = $this->generateFormSubmissionData($form->fresh());
    $payload['sig_1'] = \Tests\Helpers\SignatureFixtures::png();
    $this->postJson(route('forms.answer', $form->slug), $payload)->assertStatus(403);

    Mail::assertQueued(SignerBlockedByQuotaMail::class, fn (SignerBlockedByQuotaMail $mail) => $mail->trialOffer === null
        && ! str_contains($mail->render(), '/plan-trial'));
});

it('offers the trial in the quota warning email', function () {
    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace, ['visibility' => 'public', 'properties' => [offerSignatureField()]]);
    signedSubmissions($form, 4);

    $this->artisan('formy:notify-signature-quota')->assertSuccessful();

    Mail::assertSent(SignatureQuotaWarningMail::class, function (SignatureQuotaWarningMail $mail) use ($owner) {
        $html = $mail->render();

        return $mail->hasTo($owner->email)
            && str_contains($mail->trialOffer['url'] ?? '', '/plan-trial?surface=quota_warning_email')
            && str_contains($html, '/plan-trial?surface=quota_warning_email');
    });
});

it('tells the pricing page which no-card trial an owner can start, wherever it is offered', function () {
    expect(PlanPolicy::publicMatrix()['plan_trial'])->toBe([
        'tier' => 'basic',
        'days' => 14,
        'withheld' => array_values(array_filter(
            PlanPolicy::TRIAL_WITHHELD_FEATURES,
            fn (string $feature) => PlanPolicy::feature('basic', $feature),
        )),
    ])
        ->and(PlanPolicy::publicMatrix()['plan_trial']['withheld'])->toContain('team_invites');

    config(['formy.plan_trial.start' => 'auto']);
    expect(PlanPolicy::publicMatrix()['plan_trial'])->toBeNull();

    config(['formy.plan_trial.start' => 'offer', 'formy.plan_trial.enabled' => false]);
    expect(PlanPolicy::publicMatrix()['plan_trial'])->toBeNull();
});
