<?php

namespace Tests\Feature\Admin\Backoffice;

use App\Http\Middleware\TrackUserActivity;
use App\Models\User;
use App\Models\EmailVerificationEvent;
use App\Rules\ValidReCaptcha;
use App\Service\Acquisition\AcquisitionAttributionService;
use App\Service\Revenue\RevenueMetricContract;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;

beforeEach(function () {
    Cache::flush();
});

function acquisitionAdminUser(): User
{
    Config::set('opnform.admin_emails', ['admin@example.com']);
    Config::set('opnform.moderator_emails', ['admin@example.com']);

    return User::factory()->create(['email' => 'admin@example.com']);
}

function registerWith(array $overrides): void
{
    Http::fake([
        ValidReCaptcha::RECAPTCHA_VERIFY_URL => Http::response(['success' => true]),
    ]);

    test()->postJson('/register', array_merge([
        'name' => 'Acq User',
        'email' => 'acq@example.com',
        'password' => 'Abcd@1234',
        'password_confirmation' => 'Abcd@1234',
        'agree_terms' => true,
        'g-recaptcha-response' => 'test-token',
    ], $overrides))->assertSuccessful();
}

it('classifies organic search sign-ups from first-touch acquisition', function () {
    registerWith([
        'email' => 'organic@example.com',
        'acquisition' => [
            'landing_page' => '/features/digital-signature',
            'referrer' => 'https://www.google.com/search?q=digital+signature',
        ],
    ]);

    $user = User::where('email', 'organic@example.com')->firstOrFail();

    expect($user->acquisition_channel)->toBe('organic');
    expect($user->first_referrer_domain)->toBe('google.com');
    expect($user->first_landing_page)->toBe('/features/digital-signature');
});

it('classifies paid campaign sign-ups and keeps raw click ids', function () {
    registerWith([
        'email' => 'paid@example.com',
        'acquisition' => [
            'landing_page' => '/pricing',
            'referrer' => 'https://www.google.com/',
            'utm_source' => 'google',
            'utm_medium' => 'cpc',
            'utm_campaign' => 'brand-il',
            'gclid' => 'abc123',
        ],
    ]);

    $user = User::where('email', 'paid@example.com')->firstOrFail();

    expect($user->acquisition_channel)->toBe('paid');
    expect($user->first_utm_source)->toBe('google');
    expect($user->first_utm_medium)->toBe('cpc');
    expect($user->first_utm_campaign)->toBe('brand-il');
    expect($user->acquisition_data['gclid'] ?? null)->toBe('abc123');
});

it('classifies paid social campaign media as paid acquisition', function () {
    $result = app(AcquisitionAttributionService::class)->normalize([
        'landing_page' => '/features/digital-signature',
        'referrer' => 'https://www.instagram.com/',
        'utm_source' => 'instagram',
        'utm_medium' => 'paid_social',
        'utm_campaign' => 'signed-intake-il',
        'fbclid' => 'meta-click-123',
    ]);

    expect($result['acquisition_channel'])->toBe('paid');
    expect($result['first_utm_medium'])->toBe('paid_social');
    expect($result['acquisition_data']['fbclid'] ?? null)->toBe('meta-click-123');
});

it('normalizes legacy utm_data when no first-touch payload exists', function () {
    $service = app(AcquisitionAttributionService::class);

    $result = $service->normalize(null, [
        0 => [
            'utmParams' => ['utm_source' => 'facebook', 'utm_medium' => 'social'],
            'additionalInfo' => ['referrer' => 'https://facebook.com/', 'landingPageUrl' => 'https://formy.co.il/'],
        ],
    ]);

    expect($result['first_utm_source'])->toBe('facebook');
    expect($result['acquisition_channel'])->toBe('social');
});

it('defaults to direct when there is no referrer or campaign', function () {
    $service = app(AcquisitionAttributionService::class);

    $result = $service->normalize(['landing_page' => '/']);

    expect($result['acquisition_channel'])->toBe('direct');
});

it('records last_seen_at on authenticated activity', function () {
    $admin = acquisitionAdminUser();
    expect($admin->last_seen_at)->toBeNull();

    $this->actingAs($admin)->getJson('/admin/overview')->assertSuccessful();

    $admin->refresh();
    expect($admin->last_seen_at)->not->toBeNull();
});

/**
 * The resolution of that signal, not just its existence.
 *
 * The console now reads `last_seen_at` as a live online/offline state, so a
 * write that only lands every quarter of an hour — which is what this used to
 * do — would leave somebody who is demonstrably clicking around marked as gone
 * for most of the time they are here. Pinned in both directions: the throttle
 * has to still exist (every request writing is how this becomes a per-request
 * `UPDATE`), and it has to be short enough to answer "now".
 */
it('refreshes the activity signal within a minute rather than holding it stale', function () {
    expect(TrackUserActivity::THROTTLE_MINUTES)->toBeLessThanOrEqual(1);

    $admin = acquisitionAdminUser();

    $this->actingAs($admin)->getJson('/admin/overview')->assertSuccessful();
    $first = $admin->fresh()->last_seen_at;

    expect($first)->not->toBeNull();

    // Inside the window: the throttle still holds, so this costs no write.
    $this->travel(30)->seconds();
    $this->actingAs($admin)->getJson('/admin/overview')->assertSuccessful();

    expect($admin->fresh()->last_seen_at?->eq($first))->toBeTrue();

    // Past it: the value moves on, so a reader comparing against a one-minute
    // window sees this person as present.
    $this->travel(40)->seconds();
    $this->actingAs($admin)->getJson('/admin/overview')->assertSuccessful();

    expect($admin->fresh()->last_seen_at?->gt($first))->toBeTrue();

    $this->travelBack();
});

it('filters the user list by acquisition channel', function () {
    $admin = acquisitionAdminUser();
    User::factory()->create(['email' => 'org@example.com', 'acquisition_channel' => 'organic']);
    User::factory()->create(['email' => 'pay@example.com', 'acquisition_channel' => 'paid']);

    $payload = $this->actingAs($admin)
        ->getJson('/admin/users?channel=organic')
        ->assertSuccessful()
        ->json();

    $emails = collect($payload['data'])->pluck('email');
    expect($emails)->toContain('org@example.com');
    expect($emails)->not->toContain('pay@example.com');
});

it('filters the user list by activity bucket', function () {
    $admin = acquisitionAdminUser();
    User::factory()->create(['email' => 'active@example.com', 'last_seen_at' => now()->subDay()]);
    User::factory()->create(['email' => 'dormant@example.com', 'last_seen_at' => now()->subDays(120)]);

    $payload = $this->actingAs($admin)
        ->getJson('/admin/users?activity=active')
        ->assertSuccessful()
        ->json();

    $emails = collect($payload['data'])->pluck('email');
    expect($emails)->toContain('active@example.com');
    expect($emails)->not->toContain('dormant@example.com');
});

it('exposes acquisition + activity fields in the user summary resource', function () {
    $admin = acquisitionAdminUser();
    User::factory()->create([
        'email' => 'detail@example.com',
        'acquisition_channel' => 'referral',
        'first_referrer_domain' => 'partner.com',
        'last_seen_at' => now(),
    ]);

    $payload = $this->actingAs($admin)
        ->getJson('/admin/users?q=detail@example.com')
        ->assertSuccessful()
        ->json();

    $row = $payload['data'][0];
    expect($row['acquisition']['channel'])->toBe('referral');
    expect($row['acquisition']['referrer_domain'])->toBe('partner.com');
    expect($row['is_active'])->toBeTrue();
    expect($row)->toHaveKey('last_seen_at');
});

it('exposes the full referrer url and parses an organic search term', function () {
    $admin = acquisitionAdminUser();
    User::factory()->create([
        'email' => 'searcher@example.com',
        'acquisition_channel' => 'organic',
        'first_referrer' => 'https://www.bing.com/search?q=digital+signature+israel',
        'first_referrer_domain' => 'bing.com',
        'first_landing_page' => '/features/digital-signature',
    ]);

    $row = $this->actingAs($admin)
        ->getJson('/admin/users?q=searcher@example.com')
        ->assertSuccessful()
        ->json('data.0');

    expect($row['acquisition']['referrer'])->toBe('https://www.bing.com/search?q=digital+signature+israel');
    expect($row['acquisition']['search_term'])->toBe('digital signature israel');
    expect($row['acquisition']['landing_page'])->toBe('/features/digital-signature');
});

it('prefers the paid utm_term over a referrer query for the search term', function () {
    $admin = acquisitionAdminUser();
    User::factory()->create([
        'email' => 'paidsearch@example.com',
        'acquisition_channel' => 'paid',
        'first_referrer' => 'https://www.google.com/',
        'acquisition_data' => ['utm_term' => 'form builder', 'utm_source' => 'google'],
    ]);

    $row = $this->actingAs($admin)
        ->getJson('/admin/users?q=paidsearch@example.com')
        ->assertSuccessful()
        ->json('data.0');

    expect($row['acquisition']['search_term'])->toBe('form builder');
});

it('returns a null search term when the referrer carries no query', function () {
    $admin = acquisitionAdminUser();
    User::factory()->create([
        'email' => 'noquery@example.com',
        'acquisition_channel' => 'organic',
        'first_referrer' => 'https://www.google.com/',
        'first_referrer_domain' => 'google.com',
    ]);

    $row = $this->actingAs($admin)
        ->getJson('/admin/users?q=noquery@example.com')
        ->assertSuccessful()
        ->json('data.0');

    expect($row['acquisition']['search_term'])->toBeNull();
    expect($row['acquisition']['referrer'])->toBe('https://www.google.com/');
});

it('returns the analytics summary for admins only', function () {
    $this->getJson('/admin/analytics/summary')->assertStatus(401);

    $admin = acquisitionAdminUser();
    User::factory()->count(3)->create(['acquisition_channel' => 'organic']);
    User::factory()->create(['acquisition_channel' => 'paid', 'first_utm_source' => 'google']);

    $payload = $this->actingAs($admin)
        ->getJson('/admin/analytics/summary?range=30d')
        ->assertSuccessful()
        ->json();

    expect($payload)->toHaveKeys(['generated_at', 'range', 'period', 'coverage', 'signups', 'revenue', 'engagement', 'product', 'acquisition', 'funnel', 'email_verification', 'plans', 'retention']);
    expect($payload['range'])->toBe('30d');
    expect($payload['period'])->toHaveKeys(['start_at', 'end_at', 'comparison_start_at', 'comparison_end_at', 'comparison_available', 'granularity', 'bucket_count', 'timezone']);
    expect($payload['period']['bucket_count'])->toBeLessThanOrEqual(96);
    expect($payload['coverage'])->toHaveKeys(['users_total', 'acquisition', 'activity']);
    expect($payload['signups'])->toHaveKeys(['timeseries', 'total_in_range', 'previous_total', 'granularity']);
    expect($payload['acquisition'])->toHaveKeys(['by_channel', 'top_sources', 'top_landing_pages', 'untracked', 'coverage']);
    expect($payload['funnel'])->toHaveKeys(['signed_up', 'verified', 'built_form', 'got_response', 'subscription_status', 'previous']);
    expect($payload['email_verification'])->toHaveKeys(['within_10m', 'within_1h', 'within_24h', 'resend_requests', 'resend_users', 'resend_verified', 'resend_conversion_rate', 'provider']);
    expect($payload['revenue'])->toHaveKeys(['contract_version', 'observed_at', 'population', 'transactions', 'subscription_entitlements', 'financial_outcomes', 'signup_cohort', 'new_in_range', 'churned_in_range', 'net_in_range']);
    expect($payload['engagement'])->toHaveKeys(['dau', 'wau', 'mau', 'stickiness']);
    expect($payload['product'])->toHaveKeys(['submissions', 'forms_created', 'active_forms']);
    expect($payload['product']['submissions'])->toHaveKeys(['timeseries', 'total_in_range', 'previous_total']);

    $channels = collect($payload['acquisition']['by_channel'])->pluck('key');
    expect($channels)->toContain('organic');
});

it('rejects an invalid analytics range', function () {
    $admin = acquisitionAdminUser();

    $this->actingAs($admin)
        ->getJson('/admin/analytics/summary?range=bogus')
        ->assertStatus(422);
});

it('normalizes legacy analytics range aliases', function (string $legacy, string $canonical) {
    $admin = acquisitionAdminUser();

    $payload = $this->actingAs($admin)
        ->getJson("/admin/analytics/summary?range={$legacy}")
        ->assertSuccessful()
        ->json();

    expect($payload['range'])->toBe($canonical);
})->with([
    ['1d', '24h'],
    ['12m', '1y'],
]);

it('supports every analytics preset with bounded buckets', function (string $range) {
    $admin = acquisitionAdminUser();

    $payload = $this->actingAs($admin)
        ->getJson("/admin/analytics/summary?range={$range}")
        ->assertSuccessful()
        ->json();

    expect($payload['range'])->toBe($range)
        ->and($payload['period']['bucket_count'])->toBeGreaterThan(0)
        ->and($payload['period']['bucket_count'])->toBeLessThanOrEqual(96);
})->with(['24h', '3d', '7d', '14d', '30d', '90d', '1y', 'all']);

it('aligns daily analytics buckets to local calendar boundaries', function () {
    $now = Carbon::parse('2026-07-20T10:35:00+03:00');
    Carbon::setTestNow($now);
    $admin = acquisitionAdminUser();

    $payload = $this->actingAs($admin)
        ->getJson('/admin/analytics/summary?range=7d')
        ->assertSuccessful()
        ->json();

    $bucketStarts = collect($payload['signups']['timeseries'])
        ->map(fn (array $bucket) => Carbon::parse($bucket['date'])->setTimezone('Asia/Jerusalem'));

    expect($bucketStarts)->toHaveCount(7)
        ->and($bucketStarts->every(fn (Carbon $bucket) => $bucket->isStartOfDay()))->toBeTrue();
});

it('refreshes and replaces the cached analytics payload on demand', function () {
    $admin = acquisitionAdminUser();

    $cached = $this->actingAs($admin)
        ->getJson('/admin/analytics/summary?range=30d')
        ->assertSuccessful()
        ->json('signups.total_in_range');

    User::factory()->create(['created_at' => Carbon::now('UTC')->subMinute()]);

    $this->actingAs($admin)
        ->getJson('/admin/analytics/summary?range=30d')
        ->assertSuccessful()
        ->assertJsonPath('signups.total_in_range', $cached);

    $this->actingAs($admin)
        ->getJson('/admin/analytics/summary?range=30d&refresh=true')
        ->assertSuccessful()
        ->assertJsonPath('signups.total_in_range', $cached + 1);

    $this->actingAs($admin)
        ->getJson('/admin/analytics/summary?range=30d')
        ->assertSuccessful()
        ->assertJsonPath('signups.total_in_range', $cached + 1);
});

it('limits previous funnel conversions to the previous observation window', function () {
    $now = Carbon::parse('2026-07-20T10:00:00+03:00');
    Carbon::setTestNow($now);
    $admin = acquisitionAdminUser();
    $admin->forceFill(['created_at' => $now->copy()->subDays(10)->utc()])->save();
    User::factory()->create([
        'email' => 'previous-cohort@business.test',
        'created_at' => $now->copy()->subHours(36)->utc(),
        'email_verified_at' => $now->copy()->subHours(12)->utc(),
    ]);

    $previous = $this->actingAs($admin)
        ->getJson('/admin/analytics/summary?range=24h')
        ->assertSuccessful()
        ->json('funnel.previous');

    expect($previous['signed_up'])->toBe(1)
        ->and($previous['verified'])->toBe(0);
});

it('uses equal rolling windows and omits an invalid all-time comparison', function () {
    $now = Carbon::parse('2026-07-20T10:00:00+03:00');
    Carbon::setTestNow($now);
    $admin = acquisitionAdminUser();
    $admin->forceFill(['created_at' => $now->copy()->subDays(400)->utc()])->save();
    User::factory()->create(['created_at' => $now->copy()->subHours(23)->utc()]);
    User::factory()->create(['created_at' => $now->copy()->subHours(30)->utc()]);
    User::factory()->create(['created_at' => $now->copy()->subDays(5)->utc()]);

    $rolling = $this->actingAs($admin)
        ->getJson('/admin/analytics/summary?range=24h')
        ->assertSuccessful()
        ->json();
    $allTime = $this->actingAs($admin)
        ->getJson('/admin/analytics/summary?range=all')
        ->assertSuccessful()
        ->json();

    expect($rolling['signups']['total_in_range'])->toBe(1)
        ->and($rolling['signups']['previous_total'])->toBe(1)
        ->and($rolling['period']['bucket_count'])->toBe(24)
        ->and($allTime['period']['comparison_available'])->toBeFalse()
        ->and($allTime['period']['comparison_start_at'])->toBeNull()
        ->and($allTime['signups']['previous_total'])->toBeNull();
});

it('tracks verification timing buckets and resend conversion', function () {
    $now = Carbon::parse('2026-07-20T10:00:00Z');
    Carbon::setTestNow($now);
    Cache::flush();

    $admin = acquisitionAdminUser();
    $admin->forceFill(['created_at' => $now->copy()->subDays(40)])->save();

    $fast = User::factory()->create([
        'created_at' => $now->copy()->subDays(2),
        'email_verified_at' => $now->copy()->subDays(2)->addMinutes(5),
    ]);
    User::factory()->create([
        'created_at' => $now->copy()->subDays(2),
        'email_verified_at' => $now->copy()->subDays(2)->addMinutes(45),
    ]);
    User::factory()->create([
        'created_at' => $now->copy()->subDays(2),
        'email_verified_at' => $now->copy()->subDays(2)->addHours(4),
    ]);
    User::factory()->create([
        'created_at' => $now->copy()->subDays(3),
        'email_verified_at' => $now->copy()->subDay(),
    ]);
    $unverified = User::factory()->create([
        'created_at' => $now->copy()->subDays(2),
        'email_verified_at' => null,
    ]);

    foreach ([[$fast, 1], [$fast, 2], [$unverified, 1], [$unverified, 2]] as [$user, $sendCount]) {
        EmailVerificationEvent::query()->create([
            'user_id' => $user->id,
            'attempt_id' => (string) Str::uuid(),
            'event_type' => EmailVerificationEvent::REQUESTED,
            'source' => $sendCount === 1 ? 'registration' : 'welcome',
            'send_count' => $sendCount,
            'occurred_at' => $now->copy()->subDays(2)->addMinutes($sendCount),
        ]);
    }

    $verification = $this->actingAs($admin)
        ->getJson('/admin/analytics/summary?range=30d')
        ->assertSuccessful()
        ->json('email_verification');

    expect($verification['within_10m'])->toBe(['count' => 1, 'rate' => 20])
        ->and($verification['within_1h'])->toBe(['count' => 2, 'rate' => 40])
        ->and($verification['within_24h'])->toBe(['count' => 3, 'rate' => 60])
        ->and($verification['resend_requests'])->toBe(2)
        ->and($verification['resend_users'])->toBe(2)
        ->and($verification['resend_verified'])->toBe(1)
        ->and($verification['resend_conversion_rate'])->toBe(50);
});

it('does not promote catalog prices or an unpaid active subscription to financial outcomes', function () {
    $admin = acquisitionAdminUser();
    Http::fake();
    Config::set('pricing.test.pro.pricing.monthly', 'pri_test_pro_monthly');
    Config::set('plans.tiers.pro.price.monthly', 99);

    $user = User::factory()->create(['email' => 'unpaid@business.test']);
    $subscription = $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => 'sub_'.str_repeat('a', 26),
        'status' => 'active',
    ]);
    $subscription->items()->create([
        'product_id' => 'prod_test_pro',
        'price_id' => 'pri_test_pro_monthly',
        'status' => 'active',
        'quantity' => 1,
    ]);

    $payload = $this->actingAs($admin)
        ->getJson('/admin/analytics/summary?range=30d')
        ->assertSuccessful()
        ->json();

    expect($payload['revenue']['contract_version'])->toBe(RevenueMetricContract::VERSION)
        ->and($payload['revenue']['financial_outcomes'])->toBe(RevenueMetricContract::unavailableOutcomes())
        ->and($payload['revenue']['transactions']['historical_positive_completed_transaction_accounts'])->toBe(0)
        ->and($payload['revenue']['subscription_entitlements']['active_paddle_accounts'])->toBe(1)
        ->and($payload['revenue']['subscription_entitlements']['active_paddle_accounts_without_historical_positive_record'])->toBe(1);
    foreach (['mrr', 'arr', 'arpa', 'paying_customers', 'net_mrr', 'by_plan'] as $legacy) {
        expect($payload['revenue'])->not->toHaveKey($legacy);
    }
    Http::assertNothingSent();
});

it('wires eligible payment evidence and raw status into the dashboard without mixing their denominators', function () {
    Carbon::setTestNow(Carbon::parse('2026-09-05T12:00:00Z'));
    $admin = acquisitionAdminUser();
    $positive = User::factory()->create(['email' => 'positive@business.test', 'created_at' => now()->subDays(10)]);
    $unpaid = User::factory()->create(['email' => 'unpaid@business.test', 'created_at' => now()->subDays(10)]);
    $trial = User::factory()->create(['email' => 'trial@business.test', 'created_at' => now()->subDays(10)]);
    $internal = User::factory()->create(['email' => 'internal@formy.co.il', 'created_at' => now()->subDays(10)]);
    foreach ([$admin, $positive, $unpaid, $trial, $internal] as $index => $user) {
        $user->subscriptions()->create([
            'type' => 'default', 'paddle_id' => 'sub_'.str_pad((string) $index, 26, 'a'),
            'status' => $user->is($trial) ? 'trialing' : ($user->is($positive) ? 'canceled' : 'active'),
            'created_at' => now()->subDays(5),
        ]);
    }
    foreach ([$positive, $admin, $internal] as $index => $user) {
        $user->transactions()->create([
            'paddle_id' => 'txn_'.str_pad((string) $index, 26, 'b'),
            'status' => 'completed', 'total' => '11800', 'tax' => '1800', 'currency' => 'ILS',
            'billed_at' => now()->subDay(), 'created_at' => now()->subDay(),
        ]);
    }
    $payload = $this->actingAs($admin)->getJson('/admin/analytics/summary?range=30d')->assertSuccessful()->json();
    expect($payload['revenue']['population']['eligible_accounts'])->toBe(3)
        ->and($payload['revenue']['transactions']['historical_positive_completed_transaction_accounts'])->toBe(1)
        ->and($payload['revenue']['transactions']['excluded_owner_rows'])->toBe(2)
        ->and($payload['revenue']['subscription_entitlements']['active_paddle_accounts'])->toBe(1)
        ->and($payload['revenue']['signup_cohort']['d7']['mature_accounts'])->toBe(3)
        ->and($payload['revenue']['signup_cohort']['d30']['mature_accounts'])->toBe(0)
        ->and($payload['funnel']['totals']['signed_up'])->toBe(3)
        // Only the active Paddle subscription counts: the trial does not.
        ->and($payload['funnel']['totals']['subscription_status'])->toBe(1)
        ->and($payload['plans']['subscription_status'])->toBe(1)
        ->and($payload['plans']['subscription_status_rate'])->toBe(0.3333)
        ->and($payload['funnel']['exclusion_policy'])->toBe($payload['revenue']['exclusion_policy'])
        ->and($payload['funnel'])->not->toHaveKey('paid')
        ->and($payload['plans'])->not->toHaveKey('paid')
        ->and($payload['plans'])->not->toHaveKey('conversion_rate');
    $financialJson = json_encode($payload['revenue']);
    foreach (['@', 'billable_id', 'paddle_id', 'txn_', 'sub_'] as $private) {
        expect($financialJson)->not->toContain($private);
    }
});

it('counts only active Paddle subscriptions as the status stage and buckets trials and grants on their own', function () {
    Carbon::setTestNow(Carbon::parse('2026-09-05T12:00:00Z'));
    $admin = acquisitionAdminUser();
    $signup = fn (string $name) => User::factory()->create([
        'email' => "{$name}@business.test",
        'created_at' => now()->subDays(10),
    ]);

    $paid = $signup('paid');
    $paid->subscriptions()->create([
        'type' => 'default', 'paddle_id' => 'sub_' . Str::random(26), 'status' => 'active',
    ]);
    $signup('trial')->subscriptions()->create([
        'type' => 'default', 'paddle_id' => 'sub_' . Str::random(26), 'status' => 'trialing',
        'trial_ends_at' => now()->addDays(5),
    ]);
    $this->startSignatureTrial($signup('apptrial'));
    app(\App\Service\Admin\AdminSubscriptionService::class)->grantTier($signup('gifted'), 'pro', 30);
    $signup('free');

    $payload = $this->actingAs($admin)->getJson('/admin/analytics/summary?range=30d')->assertSuccessful()->json();
    $distribution = collect($payload['plans']['distribution'])->pluck('count', 'key')->sortKeys()->all();

    expect($payload['funnel']['totals']['signed_up'])->toBe(5)
        ->and($payload['funnel']['totals']['subscription_status'])->toBe(1)
        ->and($payload['funnel']['subscription_status_basis'])->toBe('current_active_paddle_subscription_created_before_period_end')
        ->and($payload['plans']['subscription_status'])->toBe(1)
        ->and($payload['plans']['subscription_status_rate'])->toBe(0.2)
        ->and($payload['plans']['basis'])->toBe('current_active_paddle_subscription_created_before_period_end')
        ->and($payload['plans']['distribution_basis'])->toBe('live_subscriptions_by_billing_source')
        ->and($distribution)->toBe(['app_trial' => 1, 'paddle_trial' => 1, 'paid' => 1, 'staff_grant' => 1]);
});
