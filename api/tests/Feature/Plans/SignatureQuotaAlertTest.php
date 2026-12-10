<?php

use App\Jobs\Billing\CheckSignatureQuotaThresholds;
use App\Mail\SignatureQuotaWarningMail;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\SignatureQuotaNotification;
use App\Service\Plans\SignatureQuotaAlerts;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;

/*
|--------------------------------------------------------------------------
| Signed-document balance alerts
|--------------------------------------------------------------------------
|
| 2SIGN sells "low balance alerts" on its ₪158 tier. We had nothing: the first
| time an owner learned about the limit was a PlanLimitException thrown as they
| pressed send on 200 contracts. That is the worst possible moment to find out,
| and the worst possible moment to be asked to upgrade.
|
| Four properties, each of which a naive daily job gets wrong:
|
|  1. **Warned once per threshold per window.** A daily job that re-sends every
|     morning is a filter rule waiting to happen, and the one warning that
|     matters — 100% — is the one that gets filtered with it.
|  2. **Per billing account, not per workspace.** Quota is pooled across every
|     workspace an owner administers, so mailing per workspace sends the same
|     person the same warning three times for one balance.
|  3. **Unlimited plans are never warned.** There is no balance to run out.
|  4. **A new window earns a new warning.** The allowance reset, so the alert
|     must be able to fire again.
|
*/

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
        'plans.quota_alert_thresholds' => [100, 80],
    ]);

    Mail::fake();
});

/**
 * Put a workspace at a given number of consumed signed documents by creating
 * that many completed, signed submissions — the same rows the meter counts.
 */
function consumeSignatures(App\Models\Forms\Form $form, int $count): void
{
    for ($i = 0; $i < $count; $i++) {
        FormSubmission::forceCreate([
            'form_id' => $form->id,
            'data' => [],
            'status' => FormSubmission::STATUS_COMPLETED,
            'is_signed' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }
}

it('warns the owner when the balance crosses the first threshold', function () {
    $owner = $this->createUserOnTier('lite');
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace);

    // Lite allows 25 a month; 20 is 80%.
    consumeSignatures($form, 20);

    $this->artisan('formy:notify-signature-quota')->assertSuccessful();

    Mail::assertSent(SignatureQuotaWarningMail::class, fn ($mail) => $mail->hasTo($owner->email));
});

it('says nothing while the balance is comfortable', function () {
    $owner = $this->createUserOnTier('lite');
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace);

    consumeSignatures($form, 5);

    $this->artisan('formy:notify-signature-quota')->assertSuccessful();

    Mail::assertNothingSent();
});

it('never warns a plan with no balance to run out', function () {
    // createProUser grandfathers to Unlimited, whose allowance is null.
    $owner = $this->createProUser();
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace);

    consumeSignatures($form, 400);

    $this->artisan('formy:notify-signature-quota')->assertSuccessful();

    Mail::assertNothingSent();
});

it('warns once and then stays quiet on later runs', function () {
    $owner = $this->createUserOnTier('lite');
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace);

    consumeSignatures($form, 20);

    $this->artisan('formy:notify-signature-quota')->assertSuccessful();
    $this->artisan('formy:notify-signature-quota')->assertSuccessful();
    $this->artisan('formy:notify-signature-quota')->assertSuccessful();

    Mail::assertSentCount(1);
});

it('warns again when the balance crosses the higher threshold', function () {
    $owner = $this->createUserOnTier('lite');
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace);

    consumeSignatures($form, 20);
    $this->artisan('formy:notify-signature-quota')->assertSuccessful();

    // Exhausted now. 80% has been reported; 100% has not, and it is the one
    // that explains why the next send is about to be refused.
    consumeSignatures($form, 5);
    $this->artisan('formy:notify-signature-quota')->assertSuccessful();

    Mail::assertSentCount(2);

    expect(SignatureQuotaNotification::where('user_id', $owner->id)->pluck('threshold')->sort()->values()->all())
        ->toBe([80, 100]);
});

it('warns an owner once for a balance pooled across several workspaces', function () {
    $owner = $this->createUserOnTier('lite');

    $first = $this->createUserWorkspace($owner);
    $second = $this->createUserWorkspace($owner);

    consumeSignatures($this->createForm($owner, $first), 12);
    consumeSignatures($this->createForm($owner, $second), 12);

    $this->artisan('formy:notify-signature-quota')->assertSuccessful();

    // One person, one balance, one email — not one per workspace.
    Mail::assertSentCount(1);
});

it('records the figures it warned about', function () {
    $owner = $this->createUserOnTier('lite');
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace);

    consumeSignatures($form, 25);

    $this->artisan('formy:notify-signature-quota')->assertSuccessful();

    $record = SignatureQuotaNotification::where('user_id', $owner->id)->where('threshold', 100)->firstOrFail();

    expect($record->allowance)->toBe(25)
        ->and($record->used)->toBeGreaterThanOrEqual(25)
        // Crossing 100% covers 80% in the same window, so the lower warning
        // can never arrive after the higher one.
        ->and(SignatureQuotaNotification::where('user_id', $owner->id)->pluck('threshold')->sort()->values()->all())
        ->toBe([80, 100]);
    Mail::assertSentCount(1);
});

it('reports without sending or recording anything on a dry run', function () {
    $owner = $this->createUserOnTier('lite');
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace);

    consumeSignatures($form, 25);

    $this->artisan('formy:notify-signature-quota', ['--dry-run' => true])->assertSuccessful();

    Mail::assertNothingSent();
    expect(SignatureQuotaNotification::count())->toBe(0);
});

it('links somewhere real even when no front-end URL is configured', function () {
    // `config('app.front_url', $default)` does not fall back here: the key
    // exists and is explicitly null, so the default never fires and the CTA
    // would resolve to a bare path.
    config(['app.front_url' => null, 'app.url' => 'https://formy.test']);

    $owner = $this->createUserOnTier('lite');
    $workspace = $this->createUserWorkspace($owner);
    consumeSignatures($this->createForm($owner, $workspace), 25);

    $this->artisan('formy:notify-signature-quota')->assertSuccessful();

    Mail::assertSent(
        SignatureQuotaWarningMail::class,
        fn ($mail) => str_starts_with($mail->manageUrl, 'https://formy.test')
    );
});

it('opens checkout for the plan that fits straight from a Free owner\'s warning', function () {
    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);
    consumeSignatures($this->createForm($owner, $workspace), 5);

    $this->artisan('formy:notify-signature-quota')->assertSuccessful();

    Mail::assertSent(
        SignatureQuotaWarningMail::class,
        fn ($mail) => str_contains($mail->manageUrl, '/redirect/checkout?plan=lite&source_surface=email&gate=quota_exhausted_email')
            && $mail->targetTier === 'lite'
            && $mail->linkKind === 'checkout'
            && str_contains($mail->render(), 'שדרוג למסלול לייט')
    );
});

it('takes a paying owner to the plan change for the next plan, which checkout cannot do', function () {
    $owner = $this->createUserOnTier('lite');
    $workspace = $this->createUserWorkspace($owner);
    consumeSignatures($this->createForm($owner, $workspace), 25);

    $this->artisan('formy:notify-signature-quota')->assertSuccessful();

    Mail::assertSent(SignatureQuotaWarningMail::class, function (SignatureQuotaWarningMail $mail) use ($workspace) {
        $html = $mail->render();

        return $mail->targetTier === 'basic'
            && $mail->linkKind === 'change'
            && str_contains($mail->manageUrl, '/redirect/upgrade?plan=basic&workspace='.$workspace->id.'&source_surface=email&gate=quota_exhausted_email')
            && str_contains($html, 'שדרוג למסלול בייסיק')
            && str_contains($html, 'במסלול בייסיק נכללים עד 150 מסמכים חתומים בחודש');
    });
});

it('names the next plan in the 80% warning on a paid plan too, with its own gate', function () {
    $owner = $this->createUserOnTier('basic');
    $workspace = $this->createUserWorkspace($owner);
    consumeSignatures($this->createForm($owner, $workspace), 120);

    $this->artisan('formy:notify-signature-quota')->assertSuccessful();

    Mail::assertSent(SignatureQuotaWarningMail::class, fn (SignatureQuotaWarningMail $mail) => $mail->threshold === 80
        && $mail->targetTier === 'pro'
        && str_contains($mail->manageUrl, 'plan=pro')
        && str_contains($mail->manageUrl, 'gate=quota_warning_email')
        && str_contains($mail->render(), 'במסלול פרו נכללים עד 500 מסמכים חתומים בחודש'));
});

it('asks a Pro owner to talk to us about Unlimited instead of sending them to the price list', function () {
    $owner = $this->createUserOnTier('pro');
    $workspace = $this->createUserWorkspace($owner);
    consumeSignatures($this->createForm($owner, $workspace), 500);

    $this->artisan('formy:notify-signature-quota')->assertSuccessful();

    Mail::assertSent(SignatureQuotaWarningMail::class, function (SignatureQuotaWarningMail $mail) {
        $html = $mail->render();

        return $mail->linkKind === 'contact'
            && $mail->targetTier === 'enterprise'
            && str_contains($mail->manageUrl, '/pricing?source_surface=email&gate=quota_exhausted_email#org-quote')
            && str_contains($html, 'דברו איתנו על מסלול ללא הגבלה')
            && ! str_contains($html, 'שדרוג למסלול');
    });
});

it('warns an owner about their own balance even when they administer a bigger workspace elsewhere', function () {
    // quotaOwner() resolves to the highest-tier admin. Somebody who runs their
    // own Lite workspace and was also invited as an admin to a colleague's Pro
    // one is not the quota owner of the colleague's — and if the command
    // inspected only their lowest-id workspace and gave up, their own balance
    // warning would be muted permanently.
    $colleague = $this->createUserOnTier('pro');
    $colleagueWorkspace = $this->createUserWorkspace($colleague);

    $owner = $this->createUserOnTier('lite');
    $ownWorkspace = $this->createUserWorkspace($owner);

    // Admin on the colleague's higher-tier workspace as well as their own.
    $colleagueWorkspace->users()->attach($owner->id, ['role' => 'admin']);

    consumeSignatures($this->createForm($owner, $ownWorkspace), 25);

    $this->artisan('formy:notify-signature-quota')->assertSuccessful();

    Mail::assertSent(SignatureQuotaWarningMail::class, fn ($mail) => $mail->hasTo($owner->email));
});

it('does nothing when no thresholds are configured', function () {
    config(['plans.quota_alert_thresholds' => []]);

    $owner = $this->createUserOnTier('lite');
    $workspace = $this->createUserWorkspace($owner);
    consumeSignatures($this->createForm($owner, $workspace), 25);

    $this->artisan('formy:notify-signature-quota')->assertSuccessful();

    Mail::assertNothingSent();
});

/**
 * A public form with a signature field, for submissions that really sign.
 */
function quotaAlertSignatureForm(App\Models\User $owner, App\Models\Workspace $workspace, array $attributes = []): array
{
    $signatureId = 'signature_'.Str::random(6);
    $form = test()->createForm($owner, $workspace, ['visibility' => 'public', ...$attributes]);
    $form->properties = array_merge($form->properties, [[
        'id' => $signatureId,
        'name' => 'Signature',
        'type' => 'signature',
    ]]);
    $form->save();

    return [$form, $signatureId];
}

function quotaAlertSubmitSigned(Form $form, string $signatureId)
{
    $payload = test()->generateFormSubmissionData($form->fresh());
    $payload[$signatureId] = \Tests\Helpers\SignatureFixtures::png();

    return test()->postJson(route('forms.answer', $form->slug), $payload);
}

it('warns at 80% and then at 100% as each signed document arrives, without waiting for the daily run', function () {
    // A small allowance used to cross both in a day and only ever hear about
    // the second, the next morning.
    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);
    [$form, $signatureId] = quotaAlertSignatureForm($owner, $workspace);
    consumeSignatures($form, 3);

    quotaAlertSubmitSigned($form, $signatureId)->assertSuccessful();

    Mail::assertSentCount(1);
    Mail::assertSent(SignatureQuotaWarningMail::class, fn ($mail) => $mail->threshold === 80 && $mail->hasTo($owner->email));

    quotaAlertSubmitSigned($form, $signatureId)->assertSuccessful();

    Mail::assertSentCount(2);
    Mail::assertSent(SignatureQuotaWarningMail::class, fn ($mail) => $mail->threshold === 100);

    // The morning run has nothing left to say.
    $this->artisan('formy:notify-signature-quota')->assertSuccessful();
    Mail::assertSentCount(2);
});

it('checks nothing at write time for a response to a form that cannot be signed', function () {
    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);
    [$signatureForm] = quotaAlertSignatureForm($owner, $workspace);
    consumeSignatures($signatureForm, 4);
    $plain = $this->createForm($owner, $workspace, ['visibility' => 'public']);

    $this->postJson(route('forms.answer', $plain->slug), $this->generateFormSubmissionData($plain))->assertSuccessful();

    Mail::assertNothingSent();
});

it('sends one email when a single write crosses both thresholds, and never the lower one afterwards', function () {
    $owner = $this->createUserOnTier('lite');
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace);
    consumeSignatures($form, 17);
    // A sign batch takes the account from 68% to 100% in one go.
    consumeSignatures($form, 8);

    (new CheckSignatureQuotaThresholds($workspace->id))->handle(app(SignatureQuotaAlerts::class));

    Mail::assertSentCount(1);
    Mail::assertSent(SignatureQuotaWarningMail::class, fn ($mail) => $mail->threshold === 100);
    expect(SignatureQuotaNotification::where('user_id', $owner->id)->pluck('threshold')->sort()->values()->all())
        ->toBe([80, 100]);

    // A declined chain hands a unit back and usage drops below 100% again:
    // "you are running low" must not follow "you have run out".
    Illuminate\Support\Facades\DB::table('form_submissions')->where('id', FormSubmission::where('form_id', $form->id)->max('id'))->delete();
    (new CheckSignatureQuotaThresholds($workspace->id))->handle(app(SignatureQuotaAlerts::class));
    $this->artisan('formy:notify-signature-quota')->assertSuccessful();

    Mail::assertSentCount(1);
});

it('says in the exhausted email when the allowance resets, what respondents meet, and which live forms they meet it on', function () {
    $this->travelTo(Carbon::parse('2026-10-14 10:00:00'));
    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);
    for ($i = 1; $i <= 6; $i++) {
        quotaAlertSignatureForm($owner, $workspace, ['title' => "טופס חתימה $i"]);
    }
    // Markdown in a title is text, never a link in the owner's inbox.
    [$last] = quotaAlertSignatureForm($owner, $workspace, ['title' => '[לחצו כאן](https://evil.test)']);
    $this->createForm($owner, $workspace, ['visibility' => 'public', 'title' => 'טופס בלי חתימה']);
    quotaAlertSignatureForm($owner, $workspace, ['title' => 'טיוטה עם חתימה', 'visibility' => 'draft']);
    consumeSignatures($last, 5);

    $this->artisan('formy:notify-signature-quota')->assertSuccessful();

    Mail::assertSent(SignatureQuotaWarningMail::class, function (SignatureQuotaWarningMail $mail) {
        $html = $mail->render();

        return $mail->threshold === 100
            && count($mail->liveForms) === 5
            && $mail->moreLiveForms === 2
            && $mail->resetsAt?->toDateString() === '2026-11-01'
            && str_contains($html, 'המכסה תתחדש ב-')
            && str_contains($html, 'מי שמנסה לחתום לא יכול לשלוח את הטופס')
            && str_contains($html, 'ועוד 2 טפסים')
            && str_contains($html, 'לחצו כאן')
            && ! str_contains($html, 'href="https://evil.test')
            && ! str_contains($html, 'טופס בלי חתימה')
            && ! str_contains($html, 'טיוטה עם חתימה');
    });
});

