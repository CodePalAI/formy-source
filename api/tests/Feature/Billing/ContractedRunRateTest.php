<?php

namespace Tests\Feature\Billing;

use App\Models\Billing\Subscription;
use App\Models\User;
use App\Service\Admin\AdminSubscriptionService;
use App\Service\Revenue\ContractedRunRate;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Str;

beforeEach(function () {
    Carbon::setTestNow(Carbon::parse('2026-09-05T12:00:00Z'));
    Cache::flush();
    Config::set([
        'opnform.admin_emails' => [],
        'opnform.moderator_emails' => [],
        'opnform.template_editor_emails' => [],
        'plans.currency' => 'ILS',
        'plans.tiers.pro.price.monthly' => 179,
        'plans.tiers.basic.price.yearly' => 74,
        'plans.extra_seat_price.monthly' => 29,
        'pricing.test.pro.pricing.monthly' => 'pri_run_pro_monthly',
        'pricing.test.basic.pricing.yearly' => 'pri_run_basic_yearly',
        'pricing.test.extra_user.pricing.monthly' => 'pri_run_seat_monthly',
    ]);
});

afterEach(function () {
    Carbon::setTestNow();
});

function runRateSubscription(string $email, array $items, array $attributes = []): Subscription
{
    $owner = User::factory()->create(['email' => $email]);
    $subscription = Subscription::forceCreate(array_merge([
        'billable_type' => $owner->getMorphClass(),
        'billable_id' => $owner->id,
        'type' => 'default',
        'paddle_id' => 'sub_'.Str::lower(Str::random(26)),
        'status' => Subscription::STATUS_ACTIVE,
    ], $attributes));

    foreach ($items as $priceId => $quantity) {
        $subscription->items()->create([
            'product_id' => 'prod_run',
            'price_id' => $priceId,
            'status' => 'active',
            'quantity' => $quantity,
        ]);
    }

    return $subscription;
}

function seedRunRateFixtures(): void
{
    runRateSubscription('team@customer.test', ['pri_run_pro_monthly' => 1, 'pri_run_seat_monthly' => 2]);
    runRateSubscription('yearly@customer.test', ['pri_run_basic_yearly' => 1]);
    runRateSubscription('canceling@customer.test', ['pri_run_pro_monthly' => 1], ['ends_at' => now()->addDays(10)]);

    runRateSubscription('trial@customer.test', ['pri_run_pro_monthly' => 1], ['status' => Subscription::STATUS_TRIALING]);
    runRateSubscription('granted@customer.test', ['pri_run_pro_monthly' => 1], [
        'paddle_id' => AdminSubscriptionService::MANUAL_PREFIX.Str::random(12),
    ]);
    runRateSubscription('stale@customer.test', ['pri_run_pro_monthly' => 1], ['ends_at' => now()->subDay()]);
    runRateSubscription('pastdue@customer.test', ['pri_run_pro_monthly' => 1], ['status' => 'past_due']);
    runRateSubscription('internal@codepal.ai', ['pri_run_pro_monthly' => 1]);
    runRateSubscription('enterprise@customer.test', ['pri_enterprise_contract' => 1]);
}

it('values live paid subscriptions at list price and leaves trials, grants, stale rows and staff out', function () {
    seedRunRateFixtures();

    $report = app(ContractedRunRate::class)->report();

    // Pro 179 + 2 seats x 29, Basic yearly 74/month, a canceling Pro still billing.
    expect($report['basis'])->toBe(ContractedRunRate::BASIS)
        ->and($report['currency'])->toBe('ILS')
        ->and($report['unit'])->toBe('minor')
        ->and($report['mrr'])->toBe(23700 + 7400 + 17900)
        ->and($report['arr'])->toBe((23700 + 7400 + 17900) * 12)
        ->and($report['subscriptions'])->toBe(3)
        ->and($report['accounts'])->toBe(3)
        ->and($report['arpa'])->toBe((int) round(49000 / 3))
        ->and($report['extra_seats'])->toBe(2)
        ->and($report['extra_seats_mrr'])->toBe(5800)
        ->and($report['unpriced_subscriptions'])->toBe(1)
        ->and($report['stale_subscriptions'])->toBe(1)
        ->and($report['by_tier'])->toBe([
            ['tier' => 'pro', 'subscriptions' => 2, 'mrr' => 41600],
            ['tier' => 'basic', 'subscriptions' => 1, 'mrr' => 7400],
        ])
        ->and($report['by_interval'])->toBe([
            ['interval' => 'month', 'subscriptions' => 2, 'mrr' => 41600],
            ['interval' => 'year', 'subscriptions' => 1, 'mrr' => 7400],
        ]);
});

it('reports an empty run rate as zero revenue with no average', function () {
    $report = app(ContractedRunRate::class)->report();

    expect($report['mrr'])->toBe(0)
        ->and($report['arr'])->toBe(0)
        ->and($report['accounts'])->toBe(0)
        ->and($report['arpa'])->toBeNull()
        ->and($report['by_tier'])->toBe([]);
});

it('serves the run rate inside the analytics revenue payload without legacy aliases', function () {
    Config::set('opnform.admin_emails', ['admin@example.com']);
    $admin = User::factory()->create(['email' => 'admin@example.com']);
    seedRunRateFixtures();

    $revenue = $this->actingAs($admin)
        ->getJson('/admin/analytics/summary?range=30d')
        ->assertSuccessful()
        ->json('revenue');

    expect($revenue['contracted_run_rate']['basis'])->toBe(ContractedRunRate::BASIS)
        ->and($revenue['contracted_run_rate']['mrr'])->toBe(49000)
        ->and($revenue['contracted_run_rate']['arr'])->toBe(588000)
        ->and($revenue['financial_outcomes']['net_mrr']['status'])->toBe('unavailable');
    foreach (['mrr', 'arr', 'arpa', 'paying_customers'] as $legacy) {
        expect($revenue)->not->toHaveKey($legacy);
    }
});
