<?php

namespace Tests\Feature\Admin\Backoffice;

use App\Models\Billing\Subscription;
use App\Models\User;
use App\Service\Admin\AdminSubscriptionService;
use App\Service\Billing\BillingSource;
use App\Service\Billing\SubscriptionPriceBook;
use App\Service\Billing\SubscriptionState;
use App\Service\BillingHelper;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

function subsAdmin(): User
{
    Config::set('opnform.admin_emails', ['subs-admin@example.com']);
    Config::set('opnform.moderator_emails', ['subs-admin@example.com']);

    return User::factory()->create(['email' => 'subs-admin@example.com']);
}

/**
 * Create a subscription without going through Cashier's guards, so a test can
 * build the states Paddle actually produces (including the contradictory ones).
 */
function makeSub(array $attributes = [], ?User $owner = null): Subscription
{
    $owner = $owner ?: User::factory()->create();

    return Subscription::forceCreate(array_merge([
        'billable_type' => User::class,
        'billable_id' => $owner->id,
        'type' => 'default',
        'paddle_id' => 'sub_' . Str::random(10),
        'status' => Subscription::STATUS_ACTIVE,
    ], $attributes));
}

function priceSub(string $tier, string $cadence, array $attributes = [], int $quantity = 1): Subscription
{
    $priceId = "pri_test_{$tier}_{$cadence}";
    Config::set("pricing.test.{$tier}.product_id", "prod_test_{$tier}");
    Config::set("pricing.test.{$tier}.pricing.{$cadence}", $priceId);

    $subscription = makeSub($attributes);
    $subscription->items()->create([
        'product_id' => "prod_test_{$tier}",
        'price_id' => $priceId,
        'status' => 'active',
        'quantity' => $quantity,
    ]);

    return $subscription->load('items');
}

/*
|--------------------------------------------------------------------------
| Derived state — the truth table
|--------------------------------------------------------------------------
|
| `derive()` is pure, so the whole matrix is asserted without a database. The
| ordering of its branches is the design, and these cases pin it.
|
*/

it('derives the state a row is actually in', function (
    ?string $status,
    ?string $trialEndsAt,
    ?string $pausedAt,
    ?string $endsAt,
    string $expected,
) {
    $now = Carbon::parse('2026-03-10 12:00:00');
    $at = fn (?string $value) => $value === null ? null : Carbon::parse($value);

    expect(SubscriptionState::derive($status, $at($trialEndsAt), $at($pausedAt), $at($endsAt), $now))
        ->toBe($expected);
})->with([
    'plain active' => ['active', null, null, null, 'active'],
    'active but cancels at period end' => ['active', null, null, '2026-04-01 00:00:00', 'canceling'],

    // The headline defect: Paddle still says active, the period ended weeks
    // ago. Rendering the raw column here tells an operator a lapsed customer
    // is paying.
    'active with an end date in the past' => ['active', null, null, '2026-01-30 00:00:00', 'ended'],
    'ends exactly now' => ['active', null, null, '2026-03-10 12:00:00', 'ended'],

    'trialing' => ['trialing', '2026-03-20 00:00:00', null, null, 'trialing'],
    'trial without an end date' => ['trialing', null, null, null, 'trialing'],
    'trial that already lapsed' => ['trialing', '2026-03-01 00:00:00', null, null, 'trial_expired'],
    'trial ending exactly now' => ['trialing', '2026-03-10 12:00:00', null, null, 'trial_expired'],
    'trial that is also winding down' => ['trialing', '2026-03-20 00:00:00', null, '2026-04-01 00:00:00', 'canceling'],

    // Payment failure outranks a scheduled cancellation: it is the one an
    // operator can still act on.
    'past due' => ['past_due', null, null, null, 'past_due'],
    'past due while winding down' => ['past_due', null, null, '2026-04-01 00:00:00', 'past_due'],
    'past due after it ended' => ['past_due', null, null, '2026-02-01 00:00:00', 'ended'],

    'paused now' => ['paused', null, '2026-03-01 00:00:00', null, 'paused'],
    'pause scheduled' => ['paused', null, '2026-03-20 00:00:00', null, 'pause_scheduled'],
    'paused without a date' => ['paused', null, null, null, 'paused'],

    'canceled during grace period' => ['canceled', null, null, '2026-04-01 00:00:00', 'canceling'],
    'canceled outright' => ['canceled', null, null, null, 'ended'],
    'canceled and past' => ['canceled', null, null, '2026-02-01 00:00:00', 'ended'],

    // A status Paddle grows later must survive the trip rather than be
    // mislabelled as something we do understand.
    'unknown status passes through' => ['billing_hold', null, null, null, 'billing_hold'],
]);

it('derives a grant from where it came from, not only from its columns', function (
    string $status,
    ?string $trialEndsAt,
    ?string $endsAt,
    string $source,
    string $expected,
) {
    $now = Carbon::parse('2026-03-10 12:00:00');
    $at = fn (?string $value) => $value === null ? null : Carbon::parse($value);

    expect(SubscriptionState::derive($status, $at($trialEndsAt), null, $at($endsAt), $now, $source))
        ->toBe($expected);
})->with([
    // The signature-form trial is an active manual grant with an end date.
    // From the columns alone that reads "canceling"; it is a trial.
    'signature-form trial running' => ['active', null, '2026-03-20 00:00:00', 'app_trial', 'trialing'],
    'signature-form trial past its end' => ['active', null, '2026-03-01 00:00:00', 'app_trial', 'ended'],
    'signature-form trial ended by the scheduler' => ['canceled', null, '2026-03-10 00:00:00', 'app_trial', 'ended'],
    // Revoked early (a staff revoke, or the customer bought a plan): the row
    // is canceled with its end date still ahead, and no access is left.
    'signature-form trial revoked early' => ['canceled', null, '2026-03-20 00:00:00', 'app_trial', 'ended'],
    'staff grant running' => ['active', null, '2026-04-01 00:00:00', 'staff_grant', 'canceling'],
    'staff grant revoked early' => ['canceled', null, '2026-04-01 00:00:00', 'staff_grant', 'ended'],
    // Paid rows keep their grace period: Paddle still serves them.
    'paid, canceled into its grace period' => ['canceled', null, '2026-04-01 00:00:00', 'paid', 'canceling'],
    'paddle trial' => ['trialing', '2026-03-20 00:00:00', null, 'paddle_trial', 'trialing'],
    'paddle trial lapsed' => ['trialing', '2026-03-01 00:00:00', null, 'paddle_trial', 'trial_expired'],
]);

it('flags a row whose local status contradicts its end date', function () {
    $now = Carbon::parse('2026-03-10 12:00:00');

    $lapsed = makeSub(['status' => 'active', 'ends_at' => '2026-02-01 00:00:00']);
    $closed = makeSub(['status' => 'canceled', 'ends_at' => '2026-02-01 00:00:00']);

    expect(SubscriptionState::isStale($lapsed, $now))->toBeTrue()
        ->and(SubscriptionState::isStale($closed, $now))->toBeFalse();
});

it('asks for attention only where an operator can do something', function (
    string $status,
    ?string $trialEndsAt,
    ?string $endsAt,
    ?string $expected,
) {
    $now = Carbon::parse('2026-03-10 12:00:00');
    Carbon::setTestNow($now);

    $subscription = makeSub([
        'status' => $status,
        'trial_ends_at' => $trialEndsAt,
        'ends_at' => $endsAt,
    ]);

    expect(SubscriptionState::attention($subscription, $now))->toBe($expected);

    Carbon::setTestNow();
})->with([
    'payment failing' => ['past_due', null, null, 'payment_failed'],
    'trial lapsed' => ['trialing', '2026-03-01 00:00:00', null, 'trial_expired'],
    'trial ends in three days' => ['trialing', '2026-03-13 00:00:00', null, 'trial_ending'],
    'trial ends in a month' => ['trialing', '2026-04-13 00:00:00', null, null],
    'cancels in three days' => ['active', null, '2026-03-13 00:00:00', 'ending_soon'],
    'cancels in three months' => ['active', null, '2026-06-13 00:00:00', null],
    'healthy' => ['active', null, null, null],
    'already over' => ['canceled', null, '2026-01-01 00:00:00', null],
]);

/*
|--------------------------------------------------------------------------
| Money
|--------------------------------------------------------------------------
*/

it('resolves the catalog price in minor units', function () {
    $monthly = priceSub('pro', 'monthly');

    expect(SubscriptionPriceBook::forSubscription($monthly))->toMatchArray([
        'currency' => 'ILS',
        // 179 ILS, not 179 agorot and not 17900 shekels.
        'amount' => 17900,
        'monthly_amount' => 17900,
        'interval' => 'month',
        'quantity' => 1,
        'tier' => 'pro',
    ]);
});

it('charges a yearly plan twelve times its monthly rate', function () {
    $yearly = priceSub('pro', 'yearly');

    // plans.php quotes the annual tier at its per-month rate (149), so the
    // amount actually billed is 12x that and the comparable figure is 149.
    expect(SubscriptionPriceBook::forSubscription($yearly))->toMatchArray([
        'amount' => 149 * 12 * 100,
        'monthly_amount' => 14900,
        'interval' => 'year',
    ]);
});

it('multiplies by seat quantity', function () {
    $seats = priceSub('basic', 'monthly', [], 3);

    expect(SubscriptionPriceBook::forSubscription($seats))->toMatchArray([
        'amount' => 89 * 3 * 100,
        'monthly_amount' => 89 * 3 * 100,
        'quantity' => 3,
    ]);
});

it('returns no price rather than a fictional zero for uncatalogued plans', function () {
    $enterprise = makeSub(['type' => 'enterprise']);
    $enterprise->items()->create([
        'product_id' => 'prod_enterprise_contract',
        'price_id' => 'pri_enterprise_contract',
        'status' => 'active',
        'quantity' => 1,
    ]);

    expect(SubscriptionPriceBook::forSubscription($enterprise->load('items')))->toBeNull();
});

it('falls back to a valid ISO currency when the configured one is nonsense', function () {
    Config::set('plans.currency', 'shekels');

    // An invalid code would throw inside Intl.NumberFormat on the client, which
    // is a blank screen instead of a price.
    expect(SubscriptionPriceBook::currency())->toBe('ILS');
});

/*
|--------------------------------------------------------------------------
| The list endpoint
|--------------------------------------------------------------------------
*/

it('renders the derived state, not the raw status column', function () {
    $admin = subsAdmin();
    $lapsed = makeSub(['status' => 'active', 'ends_at' => now()->subDays(40)]);

    $row = collect($this->actingAs($admin)->getJson('/admin/subscriptions')
        ->assertSuccessful()
        ->json('data'))
        ->firstWhere('id', $lapsed->id);

    expect($row['status'])->toBe('active')
        ->and($row['state'])->toBe('ended')
        ->and($row['is_stale'])->toBeTrue();
});

it('exposes the price on the row in minor units', function () {
    $admin = subsAdmin();
    $subscription = priceSub('pro', 'monthly');

    $row = collect($this->actingAs($admin)->getJson('/admin/subscriptions')
        ->assertSuccessful()
        ->json('data'))
        ->firstWhere('id', $subscription->id);

    expect($row['price'])->toMatchArray([
        'currency' => 'ILS',
        'amount' => 17900,
        'interval' => 'month',
    ]);
});

it('keeps a subscription whose owner was deleted', function () {
    $admin = subsAdmin();
    $owner = User::factory()->create();
    $orphan = makeSub([], $owner);
    DB::table('users')->where('id', $owner->id)->delete();

    $row = collect($this->actingAs($admin)->getJson('/admin/subscriptions')
        ->assertSuccessful()
        ->json('data'))
        ->firstWhere('id', $orphan->id);

    // Present, with an explicit null the client can render as "deleted user
    // #id" — money that is still being charged must never vanish from the
    // revenue screen because a row it joins to went away.
    expect($row)->not->toBeNull()
        ->and($row)->toHaveKey('user')
        ->and($row['user'])->toBeNull()
        ->and($row['billable_id'])->toBe($owner->id);
});

it('every row falls into exactly one status filter', function () {
    $admin = subsAdmin();

    makeSub(['status' => 'active']);
    makeSub(['status' => 'active', 'ends_at' => now()->addDays(3)]);
    makeSub(['status' => 'active', 'ends_at' => now()->subDays(3)]);
    makeSub(['status' => 'trialing', 'trial_ends_at' => now()->addDays(5)]);
    makeSub(['status' => 'trialing', 'trial_ends_at' => now()->subDay()]);
    makeSub(['status' => 'past_due']);
    makeSub(['status' => 'past_due', 'ends_at' => now()->addDay()]);
    makeSub(['status' => 'paused', 'paused_at' => now()->subDay()]);
    makeSub(['status' => 'paused', 'paused_at' => now()->addDays(2)]);
    makeSub(['status' => 'canceled']);
    makeSub(['status' => 'canceled', 'ends_at' => now()->addDays(9)]);
    // Trials and grants: the running signature-form trial, a staff gift, and
    // one of each revoked early.
    $this->startSignatureTrial(User::factory()->create());
    $grants = app(AdminSubscriptionService::class);
    $grants->grantTier(User::factory()->create(), 'pro', 30);
    $revokedTrial = User::factory()->create();
    $this->startSignatureTrial($revokedTrial);
    $grants->revokeManualGrants($revokedTrial);
    $revokedGift = User::factory()->create();
    $grants->grantTier($revokedGift, 'basic', 30);
    $grants->revokeManualGrants($revokedGift);

    $all = collect($this->actingAs($admin)->getJson('/admin/subscriptions?per_page=100')
        ->assertSuccessful()
        ->json('data'));

    $seen = [];

    foreach (SubscriptionState::all() as $state) {
        $ids = collect($this->actingAs($admin)
            ->getJson('/admin/subscriptions?per_page=100&status=' . $state)
            ->assertSuccessful()
            ->json('data'));

        // The filter must return exactly the rows whose badge says that state:
        // "filter by what you see" has to survive pagination.
        expect($ids->pluck('state')->unique()->all())->toBe($ids->isEmpty() ? [] : [$state]);

        $seen = array_merge($seen, $ids->pluck('id')->all());
    }

    expect(count($seen))->toBe(count(array_unique($seen)))
        ->and(count($seen))->toBe($all->count());
});

it('surfaces the rows that need an operator', function () {
    $admin = subsAdmin();

    $failing = makeSub(['status' => 'past_due']);
    $lapsedTrial = makeSub(['status' => 'trialing', 'trial_ends_at' => now()->subDay()]);
    $endingSoon = makeSub(['status' => 'active', 'ends_at' => now()->addDays(2)]);
    $healthy = makeSub(['status' => 'active']);
    $farOff = makeSub(['status' => 'active', 'ends_at' => now()->addMonths(3)]);

    $ids = collect($this->actingAs($admin)->getJson('/admin/subscriptions?per_page=100&status=attention')
        ->assertSuccessful()
        ->json('data'))->pluck('id');

    expect($ids)->toContain($failing->id, $lapsedTrial->id, $endingSoon->id)
        ->and($ids)->not->toContain($healthy->id)
        ->and($ids)->not->toContain($farOff->id);
});

it('filters by plan family on the product behind the row', function () {
    $admin = subsAdmin();

    $pro = priceSub('pro', 'monthly');
    $basic = priceSub('basic', 'monthly');
    $enterprise = makeSub(['type' => 'enterprise']);

    $onlyPro = collect($this->actingAs($admin)->getJson('/admin/subscriptions?plan=pro')
        ->assertSuccessful()->json('data'))->pluck('id');

    expect($onlyPro->all())->toBe([$pro->id]);

    $onlyEnterprise = collect($this->actingAs($admin)->getJson('/admin/subscriptions?plan=enterprise')
        ->assertSuccessful()->json('data'))->pluck('id');

    expect($onlyEnterprise->all())->toBe([$enterprise->id]);

    $custom = collect($this->actingAs($admin)->getJson('/admin/subscriptions?plan=custom')
        ->assertSuccessful()->json('data'))->pluck('id');

    // "Custom" is what the plan column shows when it cannot name a tier. An
    // enterprise contract is named Unlimited, so it belongs to that option, not
    // this one.
    expect($custom)->not->toContain($enterprise->id)
        ->and($custom)->not->toContain($pro->id)
        ->and($custom)->not->toContain($basic->id);
});

/*
 * The bug this pins was invisible in tests and obvious on the live screen: an
 * admin-granted Pro carries the synthetic `manual_pro` product id, so the plan
 * column read "פרו" while `plan=pro` — which only knew the Paddle id — returned
 * an empty list. Rather than re-testing one case, this asserts the property:
 * for every option, the filtered set is exactly the set of rows the unfiltered
 * list labels with that plan.
 */
it('keeps every plan option in step with the plan the row is labelled with', function () {
    $admin = subsAdmin();

    priceSub('pro', 'monthly');
    priceSub('basic', 'monthly');
    makeSub(['type' => 'enterprise']);
    makeSub();

    // Admin-granted Pro: a real Pro line with no Paddle product behind it.
    $granted = makeSub();
    $granted->items()->create([
        'product_id' => BillingHelper::MANUAL_PRO_PRODUCT_ID,
        'price_id' => 'manual_pro_price',
        'status' => 'active',
        'quantity' => 1,
    ]);

    // A contract carrying a stray plan item: the column short-circuits to
    // Unlimited, so the filter must too.
    $contract = makeSub(['type' => 'enterprise']);
    $contract->items()->create([
        'product_id' => 'prod_test_pro',
        'price_id' => 'pri_test_pro_monthly',
        'status' => 'active',
        'quantity' => 1,
    ]);

    $labelled = collect($this->actingAs($admin)->getJson('/admin/subscriptions?per_page=100')
        ->assertSuccessful()->json('data'))->pluck('plan_family', 'id');

    expect($labelled[$granted->id])->toBe('pro')
        ->and($labelled[$contract->id])->toBe('enterprise');

    foreach (['lite', 'basic', 'pro', 'enterprise', 'custom'] as $plan) {
        $expected = $labelled
            ->filter(fn ($family) => $plan === 'custom' ? $family === null : $family === $plan)
            ->keys()->sort()->values()->all();

        $actual = collect($this->actingAs($admin)->getJson('/admin/subscriptions?per_page=100&plan=' . $plan)
            ->assertSuccessful()->json('data'))->pluck('id')->sort()->values()->all();

        expect($actual)->toBe($expected, "plan={$plan}");
    }
});

it('rejects filters it cannot honour instead of silently ignoring them', function (string $query) {
    $this->actingAs(subsAdmin())
        ->getJson('/admin/subscriptions?' . $query)
        ->assertStatus(422);
})->with([
    'status=live',
    // The pre-rewrite option: it matched Cashier's subscription *name*, never a
    // plan, so it silently returned everything.
    'plan=default',
    'plan=free',
    'sort=amount',
]);

it('sorts by monthly-equivalent amount, highest first', function () {
    $admin = subsAdmin();

    $proYearly = priceSub('pro', 'yearly');    // 79/mo comparable, 948 charged
    $proMonthly = priceSub('pro', 'monthly');  // 99/mo
    $lite = priceSub('lite', 'monthly');       // 29/mo
    $unpriced = makeSub();

    $ids = collect($this->actingAs($admin)->getJson('/admin/subscriptions?sort=amount_high')
        ->assertSuccessful()->json('data'))->pluck('id');

    // Yearly is compared at its monthly rate, so it slots between the monthly
    // Pro and Lite rather than dwarfing everything at 948.
    expect($ids->search($proMonthly->id))->toBeLessThan($ids->search($proYearly->id))
        ->and($ids->search($proYearly->id))->toBeLessThan($ids->search($lite->id))
        ->and($ids->search($lite->id))->toBeLessThan($ids->search($unpriced->id));
});

it('sorts by customer name and keeps orphans out of the way', function () {
    $admin = subsAdmin();

    $zoe = makeSub([], User::factory()->create(['name' => 'Zoe Zabinski']));
    $adam = makeSub([], User::factory()->create(['name' => 'Adam Aaronson']));
    $ghost = User::factory()->create(['name' => 'Ghost']);
    $orphan = makeSub([], $ghost);
    DB::table('users')->where('id', $ghost->id)->delete();

    $ascending = collect($this->actingAs($admin)->getJson('/admin/subscriptions?per_page=100&sort=customer')
        ->assertSuccessful()->json('data'))->pluck('id');

    expect($ascending->search($adam->id))->toBeLessThan($ascending->search($zoe->id))
        ->and($ascending->last())->toBe($orphan->id);

    $descending = collect($this->actingAs($admin)->getJson('/admin/subscriptions?per_page=100&sort=customer_desc')
        ->assertSuccessful()->json('data'))->pluck('id');

    expect($descending->search($zoe->id))->toBeLessThan($descending->search($adam->id))
        // A row with no name sorts last in both directions: it is an absence,
        // not a value at one end of the alphabet.
        ->and($descending->last())->toBe($orphan->id);
});

it('breaks ties in the direction being sorted', function () {
    $admin = subsAdmin();

    $created = now()->subDay();
    $first = makeSub(['created_at' => $created]);
    $second = makeSub(['created_at' => $created]);

    $newest = collect($this->actingAs($admin)->getJson('/admin/subscriptions?per_page=100&sort=newest')
        ->assertSuccessful()->json('data'))->pluck('id');
    $oldest = collect($this->actingAs($admin)->getJson('/admin/subscriptions?per_page=100&sort=oldest')
        ->assertSuccessful()->json('data'))->pluck('id');

    expect($newest->search($second->id))->toBeLessThan($newest->search($first->id))
        ->and($oldest->search($first->id))->toBeLessThan($oldest->search($second->id));
});

it('puts open-ended rows behind the scheduled ones when sorting by end date', function () {
    $admin = subsAdmin();

    $soon = makeSub(['status' => 'active', 'ends_at' => now()->addDays(2)]);
    $later = makeSub(['status' => 'active', 'ends_at' => now()->addDays(30)]);
    $openEnded = makeSub(['status' => 'active']);

    $ids = collect($this->actingAs($admin)->getJson('/admin/subscriptions?per_page=100&sort=ending')
        ->assertSuccessful()->json('data'))->pluck('id');

    expect($ids->search($soon->id))->toBeLessThan($ids->search($later->id))
        // Null is not "the earliest date"; a row with no end date is not the
        // most urgent thing on the screen.
        ->and($ids->search($later->id))->toBeLessThan($ids->search($openEnded->id));
});

it('finds a customer regardless of how the search is capitalised', function () {
    $admin = subsAdmin();
    $subscription = makeSub([], User::factory()->create([
        'name' => 'Sharon Hintz',
        'email' => 'Sharon.Hintz@example.com',
    ]));

    foreach (['sharon', 'SHARON', 'Sharon Hintz', 'sharon.hintz@example.com'] as $term) {
        $ids = collect($this->actingAs($admin)->getJson('/admin/subscriptions?q=' . urlencode($term))
            ->assertSuccessful()->json('data'))->pluck('id');

        expect($ids->all())->toBe([$subscription->id], "searching for '{$term}'");
    }
});

/*
 * A wildcard search must not turn into a wildcard. This is written so it cannot
 * pass for the wrong reason: `q=%` returning nothing looks identical whether
 * the `%` was escaped correctly or whether an undeclared escape character made
 * the backslash match literally. The literal-match half of the test is what
 * tells those two apart — and it is the half that fails on SQLite without an
 * explicit `ESCAPE` clause, which is exactly the engine these tests run on.
 */
it('treats wildcards in the search term as literal characters', function () {
    $admin = subsAdmin();

    $percent = makeSub(['paddle_id' => 'padpercent'], User::factory()->create(['name' => '100% Free Ltd', 'email' => 'ops@percent.test']));
    $underscore = makeSub(['paddle_id' => 'padunderscore'], User::factory()->create(['name' => 'Anna Smith', 'email' => 'anna_smith@example.com']));
    $plain = makeSub(['paddle_id' => 'padplain'], User::factory()->create(['name' => 'Plain Customer', 'email' => 'plain@example.com']));

    $search = fn (string $term) => collect(
        $this->actingAs($admin)->getJson('/admin/subscriptions?per_page=100&q=' . urlencode($term))
            ->assertSuccessful()->json('data')
    )->pluck('id');

    // A bare wildcard is a search for the character, not for everything.
    expect($search('%')->all())->toBe([$percent->id])
        ->and($search('_')->all())->toBe([$underscore->id]);

    // And the literal character is still findable in context.
    expect($search('100%')->all())->toBe([$percent->id])
        ->and($search('anna_smith')->all())->toBe([$underscore->id]);

    // A term of only wildcards must not sweep the table.
    expect($search('%%%')->all())->toBe([])
        ->and($search('%_%')->all())->toBe([]);

    // A trailing backslash escapes nothing and matches nothing, rather than
    // consuming the closing wildcard and erroring or matching everything.
    expect($search('\\')->all())->toBe([]);

    // The escaping did not break ordinary matching.
    expect($search('padplain')->all())->toBe([$plain->id]);
});

it('loads owners and workspaces without a query per row', function () {
    $admin = subsAdmin();

    $seed = function (int $count) {
        for ($i = 0; $i < $count; $i++) {
            $owner = User::factory()->create();
            $owner->workspaces()->attach(
                \App\Models\Workspace::factory()->create()->id,
                ['role' => 'admin'],
            );
            makeSub([], $owner);
        }
    };

    $measure = function () use ($admin) {
        $count = 0;
        $listener = function () use (&$count) {
            $count++;
        };
        DB::listen($listener);
        $this->actingAs($admin)->getJson('/admin/subscriptions?per_page=100')->assertSuccessful();
        DB::flushQueryLog();

        return $count;
    };

    $seed(8);
    // Warm up first: the very first request of a test resolves things (config,
    // the acting user) that later ones already have.
    $measure();
    $withEight = $measure();

    $seed(8);
    $withSixteen = $measure();

    // Doubling the rows must not change the query count at all: owners, their
    // workspaces and the line items all come back eager-loaded.
    expect($withSixteen)->toBe($withEight)
        ->and($withEight)->toBeLessThan(10);
});

/*
|--------------------------------------------------------------------------
| Billing source — trials and grants are not revenue
|--------------------------------------------------------------------------
*/

it('shows the signature-form trial as a trial, with its emails', function () {
    // The trial's clock runs from the real time of day, so twelve days on can
    // land on Shabbat or a night and the send window would hold the reminder.
    // Holding it is covered in PlanTrialEmailWindowTest.
    Config::set('email.send_window.categories', []);
    $admin = subsAdmin();
    $owner = User::factory()->create();
    $offer = $this->startSignatureTrial($owner);
    $grant = $offer->subscription;

    $row = fn () => collect($this->actingAs($admin)->getJson('/admin/subscriptions?per_page=100')
        ->assertSuccessful()
        ->json('data'))
        ->firstWhere('id', $grant->id);

    expect($row())->toMatchArray([
        'state' => 'trialing',
        'source' => 'app_trial',
        'attention' => null,
    ])->and($row()['trial'])->toMatchArray([
        'kind' => 'app_trial',
        'ends_at' => $grant->ends_at->toIso8601String(),
        'reminder_sent_at' => null,
        'ended_email_sent_at' => null,
    ]);

    // Three days out the scheduler sends the reminder, and the row asks for
    // the same attention a Paddle trial about to end does.
    Carbon::setTestNow(Carbon::now()->addDays(12));
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();

    expect($row()['attention'])->toBe('trial_ending')
        ->and($row()['trial']['reminder_sent_at'])->not->toBeNull()
        ->and($row()['trial']['ended_email_sent_at'])->toBeNull();

    $ids = fn (string $query) => collect($this->actingAs($admin)
        ->getJson('/admin/subscriptions?per_page=100&' . $query)
        ->assertSuccessful()
        ->json('data'))->pluck('id');

    expect($ids('status=trialing'))->toContain($grant->id)
        ->and($ids('status=canceling'))->not->toContain($grant->id)
        ->and($ids('status=attention'))->toContain($grant->id);

    Carbon::setTestNow(Carbon::now()->addDays(3));
    $this->artisan('subscriptions:process-pro-grants')->assertSuccessful();

    expect($row()['state'])->toBe('ended')
        ->and($row()['source'])->toBe('app_trial')
        ->and($row()['trial']['ended_email_sent_at'])->not->toBeNull()
        ->and($ids('status=ended'))->toContain($grant->id);

    Carbon::setTestNow();
});

it('does not report an ended email for a trial revoked early', function () {
    $admin = subsAdmin();
    $owner = User::factory()->create();
    $grant = $this->startSignatureTrial($owner)->subscription;

    // Buying a plan, or a staff revoke, ends the grant without emailing.
    Carbon::setTestNow(Carbon::now()->addDays(3));
    app(AdminSubscriptionService::class)->revokeManualGrants($owner);

    $row = collect($this->actingAs($admin)->getJson('/admin/subscriptions?per_page=100')
        ->assertSuccessful()
        ->json('data'))
        ->firstWhere('id', $grant->id);

    // The row keeps its planned end; the trial ended when it was revoked.
    expect($row['state'])->toBe('ended')
        ->and($row['trial']['ended_email_sent_at'])->toBeNull()
        ->and($row['ends_at'])->toBe($grant->ends_at->toIso8601String())
        ->and($row['ended_at'])->toBe(Carbon::now()->toIso8601String())
        ->and($row['trial']['ends_at'])->toBe(Carbon::now()->toIso8601String());

    Carbon::setTestNow();
});

it('dates a revoked staff grant to its revocation, and a lapsed one to its end', function () {
    $admin = subsAdmin();
    $grants = app(AdminSubscriptionService::class);

    $revokedOwner = User::factory()->create();
    $revoked = $grants->grantTier($revokedOwner, 'pro', 30);
    $lapsed = $grants->grantTier(User::factory()->create(), 'pro', 5);

    Carbon::setTestNow(Carbon::now()->addDays(10));
    $grants->revokeManualGrants($revokedOwner);
    $grants->expireOverdueGrants();

    $rows = collect($this->actingAs($admin)->getJson('/admin/subscriptions?per_page=100')
        ->assertSuccessful()
        ->json('data'))
        ->keyBy('id');

    expect($rows[$revoked->id]['state'])->toBe('ended')
        ->and($rows[$revoked->id]['ended_at'])->toBe(Carbon::now()->toIso8601String())
        ->and($rows[$lapsed->id]['state'])->toBe('ended')
        ->and($rows[$lapsed->id]['ended_at'])->toBe($lapsed->ends_at->toIso8601String())
        // Only an ended row has an ended date.
        ->and($rows->except([$revoked->id, $lapsed->id])->pluck('ended_at')->filter()->all())->toBe([]);

    Carbon::setTestNow();
});

it('filters by where the access comes from', function () {
    $admin = subsAdmin();

    $paid = priceSub('basic', 'monthly');
    $paddleTrial = makeSub(['status' => 'trialing', 'trial_ends_at' => now()->addDays(5)]);
    $appTrial = $this->startSignatureTrial(User::factory()->create())->subscription;
    $gift = app(AdminSubscriptionService::class)->grantTier(User::factory()->create(), 'pro', 30);
    // A staff gift on top of a running trial extends the same row: from then
    // on it is a grant, not the trial.
    $extendedOwner = User::factory()->create();
    $extended = $this->startSignatureTrial($extendedOwner)->subscription;
    app(AdminSubscriptionService::class)->grantTier($extendedOwner, 'pro', 30);

    $rows = fn (string $source) => collect($this->actingAs($admin)
        ->getJson('/admin/subscriptions?per_page=100&source=' . $source)
        ->assertSuccessful()
        ->json('data'));

    $all = $rows('all');
    $sources = $all->pluck('source', 'id');
    expect($sources[$paid->id])->toBe('paid')
        ->and($sources[$paddleTrial->id])->toBe('paddle_trial')
        ->and($sources[$appTrial->id])->toBe('app_trial')
        ->and($sources[$gift->id])->toBe('staff_grant')
        ->and($sources[$extended->id])->toBe('staff_grant');

    $seen = [];
    foreach (BillingSource::subscriptionSources() as $source) {
        $matched = $rows($source);
        // The filter returns exactly the rows whose badge says that source.
        expect($matched->pluck('source')->unique()->values()->all())->toBe($matched->isEmpty() ? [] : [$source]);
        $seen = array_merge($seen, $matched->pluck('id')->all());
    }

    expect(count($seen))->toBe(count(array_unique($seen)))
        ->and(count($seen))->toBe($all->count())
        ->and($rows('trial')->pluck('id')->sort()->values()->all())
        ->toBe(collect([$paddleTrial->id, $appTrial->id])->sort()->values()->all());

    $this->actingAs($admin)->getJson('/admin/subscriptions?source=revenue')->assertStatus(422);
});

it('reports the trial on a Paddle trial row too', function () {
    $admin = subsAdmin();
    $trial = makeSub(['status' => 'trialing', 'trial_ends_at' => now()->addDays(5)]);

    $row = collect($this->actingAs($admin)->getJson('/admin/subscriptions')
        ->assertSuccessful()
        ->json('data'))
        ->firstWhere('id', $trial->id);

    expect($row['state'])->toBe('trialing')
        ->and($row['trial'])->toMatchArray([
            'kind' => 'paddle_trial',
            'ends_at' => $trial->trial_ends_at->toIso8601String(),
        ]);
});

it('puts a running trial with the trials and a revoked grant with the ended rows', function () {
    $admin = subsAdmin();

    $healthy = makeSub(['status' => 'active']);
    $appTrial = $this->startSignatureTrial(User::factory()->create())->subscription;
    $canceling = makeSub(['status' => 'active', 'ends_at' => now()->addDays(20)]);
    $revokedOwner = User::factory()->create();
    $revoked = app(AdminSubscriptionService::class)->grantTier($revokedOwner, 'pro', 30);
    app(AdminSubscriptionService::class)->revokeManualGrants($revokedOwner);

    $order = collect($this->actingAs($admin)->getJson('/admin/subscriptions?per_page=100&sort=urgency')
        ->assertSuccessful()
        ->json('data'))->pluck('id')->all();

    // Same bucket order as the state each row derives to: trialing, then
    // canceling, then active, then ended.
    expect(array_values(array_intersect($order, [$healthy->id, $appTrial->id, $canceling->id, $revoked->id])))
        ->toBe([$appTrial->id, $canceling->id, $healthy->id, $revoked->id]);
});

it('classifies trials and grants without a query per row', function () {
    $admin = subsAdmin();
    $grants = app(AdminSubscriptionService::class);

    $seed = function (int $count) use ($grants) {
        for ($i = 0; $i < $count; $i++) {
            $this->startSignatureTrial(User::factory()->create());
            $grants->grantTier(User::factory()->create(), 'pro', 30);
            makeSub(['status' => 'trialing', 'trial_ends_at' => now()->addDays(5)]);
        }
    };

    $measure = function () use ($admin) {
        $count = 0;
        DB::listen(function () use (&$count) {
            $count++;
        });
        $this->actingAs($admin)->getJson('/admin/subscriptions?per_page=100')->assertSuccessful();

        return $count;
    };

    $seed(3);
    $measure();
    $withThree = $measure();

    $seed(3);
    $withSix = $measure();

    expect($withSix)->toBe($withThree);
});

it('is closed to everyone but admins', function () {
    $this->getJson('/admin/subscriptions')->assertStatus(401);

    $this->actingAs(User::factory()->create())
        ->getJson('/admin/subscriptions')
        ->assertStatus(403);
});
