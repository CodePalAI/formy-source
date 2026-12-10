<?php

use App\Mail\SignatureQuotaWarningMail;
use App\Mail\SignerBlockedByQuotaMail;
use App\Models\Billing\ProGrantOffer;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Plans\PlanPolicy;
use App\Service\Plans\SignedAllowance;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Mail;

/**
 * The signed-document allowance during the signature-form trial.
 *
 * The trial's grant is anchored like a subscription, so its counting window
 * runs a month. The trial ends after 14 days, though, and the account returns
 * to Free with a fresh Free month. Every surface that states the allowance
 * says so: the trial's end, not a billing period that "resets" a month on.
 * Counting and enforcement do not change.
 */
beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
        'plans.quota_alert_thresholds' => [100, 80],
        'email.send_window.categories' => [],
    ]);
    Cache::flush();
});

function trialAllowanceAccount($test): array
{
    $owner = $test->createUser();
    $workspace = $test->createUserWorkspace($owner);
    $offer = $test->startSignatureTrial($owner, $workspace);
    $owner->flushCache();
    // Signed documents count from the grant's start, a moment later.
    Carbon::setTestNow(Carbon::now()->addMinute());
    $form = Form::query()->where('workspace_id', $workspace->id)->firstOrFail();

    return [$owner, Workspace::find($workspace->id), $offer, $form];
}

function signTrialDocuments(Form $form, int $count): void
{
    for ($i = 0; $i < $count; $i++) {
        FormSubmission::forceCreate([
            'form_id' => $form->id,
            'status' => FormSubmission::STATUS_COMPLETED,
            'is_signed' => true,
            'data' => ['sig_1' => \Tests\Helpers\SignatureFixtures::png()],
        ]);
    }
}

function trialDay(ProGrantOffer $offer, string $locale): string
{
    return $offer->access_ends_at->copy()
        ->setTimezone(config('email.send_window.timezone', 'Asia/Jerusalem'))
        ->locale($locale)
        ->isoFormat('LL');
}

afterEach(fn () => Carbon::setTestNow());

it('ends the shown window at the trial\'s end, while counting and the witness keep the billing period', function () {
    [, $workspace, $offer] = trialAllowanceAccount($this);

    $shown = PlanPolicy::signedSubmissionsShownWindow($workspace);
    $windowEnd = PlanPolicy::signedSubmissionsWindowEnd($workspace);

    expect($shown['resets_at']->equalTo($offer->access_ends_at))->toBeTrue()
        ->and($shown['trial']['ends_at']->equalTo($offer->access_ends_at))->toBeTrue()
        ->and($shown['trial']['free_limit'])->toBe(5)
        // What enforces and what the entitlement witness reads stay as they were.
        ->and(PlanPolicy::signedSubmissionsWindow($workspace))->toBe('period')
        ->and(PlanPolicy::signedSubmissionsAllowance($workspace))->toBe(150)
        ->and($windowEnd->greaterThan($offer->access_ends_at))->toBeTrue();

    $payload = SignedAllowance::forWorkspace($workspace);
    expect($payload['window'])->toBe('period')
        ->and(Carbon::parse($payload['resets_at'])->equalTo($offer->access_ends_at))->toBeTrue()
        ->and(Carbon::parse($payload['trial']['ends_at'])->equalTo($offer->access_ends_at))->toBeTrue()
        ->and($payload['trial']['free_limit'])->toBe(5);
});

it('states the trial on the workspace record and in the billing usage meter', function () {
    [$owner, $workspace, $offer] = trialAllowanceAccount($this);
    $this->actingAsUser($owner);

    $record = collect($this->getJson(route('open.workspaces.index'))->assertOk()->json())->firstWhere('id', $workspace->id);
    expect($record['signed_submissions_window'])->toBe('period')
        ->and(Carbon::parse($record['signed_submissions_resets_at'])->equalTo($offer->access_ends_at))->toBeTrue()
        ->and(Carbon::parse($record['signed_submissions_trial']['ends_at'])->equalTo($offer->access_ends_at))->toBeTrue()
        ->and($record['signed_submissions_trial']['free_limit'])->toBe(5);

    $meter = $this->getJson(route('subscription.overview'))->assertOk()->json('usage.account.signed_submissions');
    expect(Carbon::parse($meter['window_end'])->equalTo($offer->access_ends_at))->toBeTrue()
        ->and(Carbon::parse($meter['trial']['ends_at'])->equalTo($offer->access_ends_at))->toBeTrue()
        ->and($meter['trial']['free_limit'])->toBe(5);
});

it('states no trial for an account the trial does not supply', function (string $case) {
    $owner = match ($case) {
        'free' => $this->createUser(),
        'paid' => $this->createUserOnTier('basic'),
        'staff gift' => tap($this->createUser(), fn (User $user) => app(\App\Service\Admin\AdminSubscriptionService::class)
            ->grantTier($user, 'basic', \App\Service\Admin\GrantDuration::days(14))),
    };
    $workspace = $this->createUserWorkspace($owner);
    $owner->flushCache();

    $shown = PlanPolicy::signedSubmissionsShownWindow(Workspace::find($workspace->id));
    $end = PlanPolicy::signedSubmissionsWindowEnd(Workspace::find($workspace->id));

    expect($shown['trial'])->toBeNull()
        ->and($shown['resets_at']?->toIso8601String())->toBe($end?->toIso8601String());
})->with(['free', 'paid', 'staff gift']);

it('words the balance warning as the trial, with its end and what Free allows after', function () {
    [$owner, , $offer, $form] = trialAllowanceAccount($this);
    Mail::fake();
    signTrialDocuments($form, 120);

    $this->artisan('formy:notify-signature-quota')->assertSuccessful();

    Mail::assertSent(SignatureQuotaWarningMail::class, function (SignatureQuotaWarningMail $mail) use ($owner, $offer) {
        $he = $mail->render();
        $en = (clone $mail)->locale('en')->render();

        return $mail->hasTo($owner->email)
            && $mail->trialEndsAt->equalTo($offer->access_ends_at)
            && str_contains($he, 'בתקופת הניסיון')
            && str_contains($he, 'תקופת הניסיון שלכם מסתיימת ב-'.trialDay($offer, 'he').', ומאותו יום המסלול החינמי כולל 5 מסמכים חתומים בחודש.')
            && ! str_contains($he, 'בתקופת החיוב')
            && str_contains($en, 'during the trial')
            && str_contains($en, 'Your trial ends on '.trialDay($offer, 'en').'. From then on, the free plan includes 5 signed documents a month.')
            && ! str_contains($en, 'billing period');
    });
});

it('tells an exhausted trial account when signing resumes, on Free, instead of a reset', function () {
    [$owner, , $offer, $form] = trialAllowanceAccount($this);
    Mail::fake();
    signTrialDocuments($form, 150);

    $this->artisan('formy:notify-signature-quota')->assertSuccessful();

    Mail::assertSent(SignatureQuotaWarningMail::class, function (SignatureQuotaWarningMail $mail) use ($offer) {
        $he = $mail->render();
        $en = (clone $mail)->locale('en')->render();

        return $mail->used === 150
            && $mail->resetsAt->equalTo($offer->access_ends_at)
            && str_contains($he, 'אפשר יהיה לחתום שוב ב-'.trialDay($offer, 'he').', במסלול החינמי (5 בחודש), או מיד עם מסלול בתשלום.')
            && str_contains($he, 'עד סוף תקופת הניסיון')
            && str_contains($he, 'עד '.trialDay($offer, 'he').' אי אפשר לחתום')
            && ! str_contains($he, 'המכסה תתחדש')
            && ! str_contains($he, 'בתקופת החיוב')
            && str_contains($en, 'Signing resumes on '.trialDay($offer, 'en').', on the free plan (5 a month), or right away with a paid plan.')
            && str_contains($en, 'until the trial ends or you move up a plan')
            && ! str_contains($en, 'allowance resets')
            && ! str_contains($en, 'billing period');
    });
});

it('tells the owner and the form\'s creator when signing resumes after the trial when a signer is refused', function () {
    [$owner, $workspace, $offer, $form] = trialAllowanceAccount($this);
    $member = $this->createUser();
    $member->workspaces()->attach($workspace->id, ['role' => User::ROLE_USER]);
    $form->forceFill(['creator_id' => $member->id])->save();
    Mail::fake();
    signTrialDocuments($form, 150);

    $payload = $this->generateFormSubmissionData($form->fresh());
    $payload['sig_1'] = \Tests\Helpers\SignatureFixtures::png();
    $this->postJson(route('forms.answer', $form->slug), $payload)
        ->assertStatus(403)
        ->assertJsonPath('code', 'signed_submissions');

    foreach ([$owner, $member] as $recipient) {
        Mail::assertQueued(SignerBlockedByQuotaMail::class, function (SignerBlockedByQuotaMail $mail) use ($recipient, $offer) {
            if (! $mail->hasTo($recipient->email)) {
                return false;
            }
            $he = $mail->render();
            $en = (clone $mail)->locale('en')->render();

            return $mail->trialEndsAt->equalTo($offer->access_ends_at)
                && str_contains($he, 'בתקופת הניסיון')
                && str_contains($he, 'אפשר יהיה לחתום שוב ב-'.trialDay($offer, 'he').', במסלול החינמי (5 בחודש)')
                && ! str_contains($he, 'בתקופת החיוב')
                && str_contains($en, 'during the trial')
                && str_contains($en, 'Signing resumes on '.trialDay($offer, 'en').', on the free plan (5 a month)')
                && ! str_contains($en, 'billing period');
        });
    }
});
