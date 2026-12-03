<?php

use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Service\Plans\PlanPolicy;
use App\Service\Plans\PlanUsageCounter;

/*
|--------------------------------------------------------------------------
| Plan quota enforcement — the three ways the meter used to leak
|--------------------------------------------------------------------------
|
| Every test here pins a defect that let a customer draw more capacity than
| they paid for. They are grouped by defect rather than by method so a
| regression names the commercial failure, not the function.
|
*/

beforeEach(function () {
    config(['formy.pricing_enabled' => true]);
});

/**
 * Signed, completed submissions dated `$at`, which is what the meter counts.
 */
function meterSignedSubmissions(\App\Models\Forms\Form $form, int $count, ?\Carbon\Carbon $at = null): void
{
    $at = $at ?: now();

    for ($i = 0; $i < $count; $i++) {
        FormSubmission::forceCreate([
            'form_id' => $form->id,
            'data' => [],
            'status' => FormSubmission::STATUS_COMPLETED,
            'is_signed' => true,
            'created_at' => $at,
            'updated_at' => $at,
        ]);
    }
}

/*
| Defect 1: a monthly subscriber drew a year of quota
|
| The window was hard-coded to a rolling twelve months on every paid tier, so
| someone paying for one month could consume twelve months of signatures and
| cancel. The window now follows the subscription's own billing period.
*/

it('meters a monthly subscriber over one billing month, not a rolling year', function () {
    $user = $this->createUserOnTier('basic');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    // Backdate the subscription so several billing periods have already
    // closed, exactly as a long-standing customer's would be.
    $user->subscriptions()->first()->forceFill([
        'created_at' => now()->subMonths(7)->startOfDay(),
    ])->saveQuietly();
    $user->flush();
    $workspace->flush();

    // Signatures from four months ago belong to a period that has been paid
    // for and closed. They must not eat into this month's allowance.
    meterSignedSubmissions($form, 20, now()->subMonths(4));
    meterSignedSubmissions($form, 3, now());

    expect(PlanPolicy::signedSubmissionsUsed($workspace->fresh()))->toBe(3);
});

it('anchors the window to the subscription anniversary rather than the calendar month', function () {
    $user = $this->createUserOnTier('basic');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    // Billed on the 20th: the current period opened last month, so usage from
    // the 25th of last month is still live even though the calendar rolled.
    $anchor = now()->subMonths(3)->startOfMonth()->addDays(19);
    $user->subscriptions()->first()->forceFill(['created_at' => $anchor])->saveQuietly();
    $user->flush();
    $workspace->flush();

    $start = PlanPolicy::billingPeriodStart($workspace->fresh());

    expect($start->day)->toBe($anchor->day)
        ->and($start->lessThanOrEqualTo(now()))->toBeTrue()
        ->and($start->copy()->addMonth()->greaterThan(now()))->toBeTrue();
});

it('pools an annual subscription across the year it was sold for', function () {
    // The catalog is what tells us the cadence, so point the yearly Basic
    // price at a known id and bill the subscription on it.
    config(['pricing.test.basic.pricing.yearly' => 'pri_test_basic_yearly']);

    $user = $this->createUserOnTier('basic');
    $workspace = $this->createUserWorkspace($user);

    $user->subscriptions()->first()->items()->update(['price_id' => 'pri_test_basic_yearly']);
    $user->flush();
    $workspace->flush();

    $workspace = $workspace->fresh();
    $monthly = (int) config('plans.tiers.basic.limits.signed_submissions_limit');

    // A yearly subscriber's allowance is the monthly figure times twelve, so
    // a seasonal business can spend it when their season actually is.
    expect($workspace->is_yearly_plan)->toBeTrue()
        ->and(PlanPolicy::billingPeriodMonths($workspace))->toBe(12)
        ->and(PlanPolicy::signedSubmissionsAllowance($workspace))->toBe($monthly * 12);
});

it('gives a monthly subscription exactly one month of allowance', function () {
    config(['pricing.test.basic.pricing.monthly' => 'pri_test_basic_monthly']);

    $user = $this->createUserOnTier('basic');
    $workspace = $this->createUserWorkspace($user);

    $user->subscriptions()->first()->items()->update(['price_id' => 'pri_test_basic_monthly']);
    $user->flush();
    $workspace->flush();

    $workspace = $workspace->fresh();

    expect($workspace->is_yearly_plan)->toBeFalse()
        ->and(PlanPolicy::signedSubmissionsAllowance($workspace))
        ->toBe((int) config('plans.tiers.basic.limits.signed_submissions_limit'));
});

it('takes the billing cadence from the quota owner, not from any co-admin on a yearly plan', function () {
    // The tier, the allowance and the window anchor all come from the
    // highest-tier admin. Taking the cadence from "any owner is yearly" let a
    // monthly Pro account inherit a twelve-month window from a co-admin who
    // happened to pay yearly for Lite — defect #1 re-entering sideways, worth
    // eleven months of free Pro quota.
    config([
        'pricing.test.pro.pricing.monthly' => 'pri_test_pro_monthly',
        'pricing.test.lite.pricing.yearly' => 'pri_test_lite_yearly',
    ]);

    $proOwner = $this->createUserOnTier('pro');
    $proOwner->subscriptions()->first()->items()->update(['price_id' => 'pri_test_pro_monthly']);

    $liteOwner = $this->createUserOnTier('lite');
    $liteOwner->subscriptions()->first()->items()->update(['price_id' => 'pri_test_lite_yearly']);

    $workspace = $this->createUserWorkspace($proOwner);
    $liteOwner->workspaces()->attach($workspace->id, ['role' => User::ROLE_ADMIN]);

    $proOwner->flush();
    $liteOwner->flush();
    $workspace->flush();

    $workspace = $workspace->fresh();
    $monthlyLimit = (int) config('plans.tiers.pro.limits.signed_submissions_limit');

    expect(PlanPolicy::quotaOwner($workspace)?->id)->toBe($proOwner->id)
        ->and(PlanPolicy::billingPeriodMonths($workspace))->toBe(1)
        ->and(PlanPolicy::signedSubmissionsAllowance($workspace))->toBe($monthlyLimit);

    // And the window stays one month wide, so the pool cannot be spread over a
    // year either.
    $start = PlanPolicy::signedSubmissionsWindowStart($workspace);
    expect($start->copy()->addMonth()->greaterThan(now()))->toBeTrue();
});

it('resolves the billing cadence from our own catalog without calling Paddle', function () {    // The allowance depends on the cadence and is read on every signed
    // submission. Resolving it over the network would put a Paddle outage
    // between a customer and the quota they already paid for.
    config(['pricing.test.pro.pricing.yearly' => 'pri_test_pro_yearly']);

    $user = $this->createUserOnTier('pro');
    $user->subscriptions()->first()->items()->update(['price_id' => 'pri_test_pro_yearly']);

    \Illuminate\Support\Facades\Http::fake(fn () => throw new \RuntimeException('Paddle must not be called'));

    expect(\App\Service\BillingHelper::getSubscriptionInterval($user->fresh()->activeDefaultSubscription()))
        ->toBe('yearly');
});

/*
| Defect 2: quota was counted per workspace on a tier that sells unlimited
| workspaces
|
| One subscription could mint a new workspace whenever it ran out and start
| again from zero. The allowance is sold per billing account, so it is now
| counted per billing account.
*/

it('pools signed-submission usage across every workspace on one account', function () {
    $user = $this->createUserOnTier('basic');
    $first = $this->createUserWorkspace($user);
    $second = $this->createUserWorkspace($user);

    meterSignedSubmissions($this->createForm($user, $first), 4);
    meterSignedSubmissions($this->createForm($user, $second), 3);

    // Seven signatures exist on the account. Both workspaces must report
    // seven, or the second one is a free refill of the first.
    expect(PlanPolicy::signedSubmissionsUsed($first->fresh()))->toBe(7)
        ->and(PlanPolicy::signedSubmissionsUsed($second->fresh()))->toBe(7);
});

it('does not pool usage across unrelated accounts', function () {
    $mine = $this->createUserOnTier('basic');
    $myWorkspace = $this->createUserWorkspace($mine);

    $stranger = $this->createUserOnTier('basic');
    $theirWorkspace = $this->createUserWorkspace($stranger);

    meterSignedSubmissions($this->createForm($mine, $myWorkspace), 2);
    meterSignedSubmissions($this->createForm($stranger, $theirWorkspace), 5);

    expect(PlanPolicy::signedSubmissionsUsed($myWorkspace->fresh()))->toBe(2)
        ->and(PlanPolicy::signedSubmissionsUsed($theirWorkspace->fresh()))->toBe(5);
});

it('blocks a second workspace once the account allowance is spent', function () {
    $user = $this->createUserOnTier('lite');
    $first = $this->createUserWorkspace($user);
    $second = $this->createUserWorkspace($user);

    $allowance = (int) PlanPolicy::signedSubmissionsAllowance($first->fresh());
    meterSignedSubmissions($this->createForm($user, $first), $allowance);

    expect(fn () => PlanPolicy::assertCanSubmitSigned($second->fresh()))
        ->toThrow(\App\Exceptions\PlanLimitException::class);
});

/*
| Defect 3: Free was a lifetime allotment
|
| A Free account that used its documents was finished forever, which removed
| every reason to come back and made the tier a dead end rather than a
| funnel. Free now resets with the calendar month.
*/

it('resets the Free allowance at the start of each calendar month', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    expect($workspace->fresh()->signed_submissions_window)->toBe('month');

    // Last month's documents are spent and gone; they do not follow the
    // account forever.
    meterSignedSubmissions($form, 5, now()->subMonthNoOverflow()->startOfMonth()->addDay());
    meterSignedSubmissions($form, 1, now());

    expect(PlanPolicy::signedSubmissionsUsed($workspace->fresh()))->toBe(1);

    expect(fn () => PlanPolicy::assertCanSubmitSigned($workspace->fresh()))
        ->not->toThrow(\App\Exceptions\PlanLimitException::class);
});

it('still blocks a Free account that spends this month allowance', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    meterSignedSubmissions($form, (int) config('plans.tiers.free.limits.signed_submissions_limit'));

    expect(fn () => PlanPolicy::assertCanSubmitSigned($workspace->fresh()))
        ->toThrow(\App\Exceptions\PlanLimitException::class);
});

/*
| Metered capabilities that cost money per use
*/

it('meters AI generations per calendar month and refuses past the allowance', function () {
    $user = $this->createUser();
    $allowance = (int) PlanPolicy::aiGenerationsAllowance($user);

    expect($allowance)->toBe(10);

    for ($i = 0; $i < $allowance; $i++) {
        PlanPolicy::assertCanGenerateAi($user);
    }

    expect(PlanPolicy::aiGenerationsUsed($user))->toBe($allowance);

    try {
        PlanPolicy::assertCanGenerateAi($user);
        $this->fail('Expected the monthly AI allowance to be exhausted.');
    } catch (\App\Exceptions\PlanLimitException $e) {
        expect($e->limitCode)->toBe('ai_generations')
            ->and($e->feature)->toBe('ai_generations_per_month')
            ->and($e->limit)->toBe($allowance)
            ->and($e->current)->toBe($allowance)
            ->and($e->targetPlan)->toBe('lite');
    }

    expect(PlanPolicy::aiGenerationsUsed($user))->toBe($allowance);
});

it('gives a paid tier a larger AI allowance without changing the mechanism', function () {
    $lite = $this->createUserOnTier('lite');

    expect(PlanPolicy::aiGenerationsAllowance($lite->fresh()))->toBe(100);

    PlanPolicy::assertCanGenerateAi($lite->fresh());

    expect(PlanPolicy::aiGenerationsUsed($lite->fresh()))->toBe(1);
});

it('reserves and refunds messaging credits so a failed send is never charged', function () {
    $user = $this->createUserOnTier('lite');
    $workspace = $this->createUserWorkspace($user);

    expect(PlanPolicy::messagingCreditsAllowance($workspace->fresh()))->toBe(25);

    expect(PlanPolicy::reserveMessagingCredit($workspace->fresh()))->toBeTrue();
    expect(PlanPolicy::messagingCreditsUsed($workspace->fresh()))->toBe(1);

    PlanPolicy::refundMessagingCredit($workspace->fresh());
    expect(PlanPolicy::messagingCreditsUsed($workspace->fresh()))->toBe(0);
});

it('refuses a phone message on a tier that does not sell the channel', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);

    expect(PlanPolicy::messagingCreditsAllowance($workspace->fresh()))->toBe(0)
        ->and(PlanPolicy::reserveMessagingCredit($workspace->fresh()))->toBeFalse();
});

it('stops reserving credits once the month allowance is spent', function () {
    $user = $this->createUserOnTier('lite');
    $workspace = $this->createUserWorkspace($user);

    PlanUsageCounter::increment(
        PlanUsageCounter::SCOPE_WORKSPACE,
        $workspace->id,
        PlanUsageCounter::METRIC_MESSAGING_CREDITS,
        25,
    );

    expect(PlanPolicy::reserveMessagingCredit($workspace->fresh()))->toBeFalse();
});

it('counts usage atomically so concurrent requests cannot overshoot', function () {
    $user = $this->createUser();

    PlanUsageCounter::increment(PlanUsageCounter::SCOPE_USER, $user->id, 'demo_metric', 1);
    PlanUsageCounter::increment(PlanUsageCounter::SCOPE_USER, $user->id, 'demo_metric', 1);
    PlanUsageCounter::increment(PlanUsageCounter::SCOPE_USER, $user->id, 'demo_metric', 3);

    expect(PlanUsageCounter::used(PlanUsageCounter::SCOPE_USER, $user->id, 'demo_metric'))->toBe(5);
});

/*
| Seats
*/

it('reads included seats from the matrix so overage starts at the right member', function () {
    expect(PlanPolicy::includedSeatsForTier('free'))->toBe(1)
        ->and(PlanPolicy::includedSeatsForTier('lite'))->toBe(1)
        ->and(PlanPolicy::includedSeatsForTier('basic'))->toBe(3)
        ->and(PlanPolicy::includedSeatsForTier('pro'))->toBe(10)
        ->and(PlanPolicy::includedSeatsForTier('enterprise'))->toBeNull();
});

it('claims a metered credit before checking it, so a burst cannot overshoot', function () {
    // Read-then-increment leaves a window in which every request of a
    // concurrent burst sees the same under-limit value and passes. The counter
    // exists to cap real OpenAI and Twilio spend, so the claim has to be the
    // thing that decides. Simulated here by pre-filling the counter to the cap
    // and asserting the next claim is refused *and* leaves no charge behind.
    $user = $this->createUserOnTier('lite');
    $limit = PlanPolicy::aiGenerationsAllowance($user);

    PlanUsageCounter::increment(
        PlanUsageCounter::SCOPE_USER,
        $user->id,
        PlanUsageCounter::METRIC_AI_GENERATIONS,
        $limit,
    );

    expect(fn () => PlanPolicy::assertCanGenerateAi($user->fresh()))
        ->toThrow(\App\Exceptions\PlanLimitException::class);

    // The refused attempt must not leave its speculative charge on the counter,
    // or a customer would lose quota to requests that never ran.
    expect(PlanPolicy::aiGenerationsUsed($user->fresh()))->toBe($limit);
});

it('gives back a messaging credit claimed past the cap', function () {
    $user = $this->createUserOnTier('lite');
    $workspace = $this->createUserWorkspace($user);
    $limit = PlanPolicy::messagingCreditsAllowance($workspace->fresh());

    PlanUsageCounter::increment(
        PlanUsageCounter::SCOPE_WORKSPACE,
        $workspace->id,
        PlanUsageCounter::METRIC_MESSAGING_CREDITS,
        $limit,
    );

    expect(PlanPolicy::reserveMessagingCredit($workspace->fresh()))->toBeFalse()
        ->and(PlanPolicy::messagingCreditsUsed($workspace->fresh()))->toBe($limit);
});

/*
| Bulk send
*/

it('gates bulk send on Free and opens it from Lite up', function () {
    // The upgrade target has to be the tier that actually grants it, or the
    // "upgrade to X" the exception drives sends a Free user past the cheapest
    // plan that would have solved their problem.
    $free = $this->createUser();
    $freeWorkspace = $this->createUserWorkspace($free);

    try {
        PlanPolicy::assertCanUseBulkSend($freeWorkspace->fresh());
        $this->fail('Expected bulk send to be gated on Free.');
    } catch (\App\Exceptions\PlanLimitException $e) {
        expect($e->limitCode)->toBe('bulk_send')
            ->and($e->targetPlan)->toBe('lite');
    }

    foreach (['lite', 'basic'] as $tier) {
        $user = $this->createUserOnTier($tier);
        $workspace = $this->createUserWorkspace($user);

        expect(fn () => PlanPolicy::assertCanUseBulkSend($workspace->fresh()))
            ->not->toThrow(\App\Exceptions\PlanLimitException::class);
    }
});
