<?php

use App\Models\Billing\DiscountEligibilityRequest;
use App\Models\User;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

/*
 * A member a partner sent (its signup_ref, or the partner link kept in the
 * tab) checks out its first subscription on a transaction that already
 * carries the partner's discount for the chosen interval. The browser is
 * told the percent and the number of payments, never the discount id.
 */

const PARTNER_MONTHLY_DISCOUNT = 'dsc_01partnermonthly0000000000';
const PARTNER_YEARLY_DISCOUNT = 'dsc_01partneryearly00000000000';

beforeEach(function () {
    $prices = [];
    foreach (['lite', 'basic', 'pro'] as $family) {
        $prices["pricing.test.{$family}.product_id"] = "pro_test_{$family}";
        foreach (['monthly', 'yearly'] as $interval) {
            $prices["pricing.test.{$family}.pricing.{$interval}"] = "pri_test_{$family}_{$interval}";
            $prices["pricing.trial_prices.test.{$family}.{$interval}"] = "pri_test_{$family}_{$interval}_trial";
        }
    }

    config([
        'formy.pricing_enabled' => true,
        'pricing.trial_days' => 14,
        'pricing.discount_id' => 'dsc_nonprofit_student_50',
        'pricing.partner_discounts.partner_forum_cpa.monthly.discount_id' => PARTNER_MONTHLY_DISCOUNT,
        'pricing.partner_discounts.partner_forum_cpa.yearly.discount_id' => PARTNER_YEARLY_DISCOUNT,
        'app.front_url' => 'https://formy.test',
        ...$prices,
    ]);

    Http::preventStrayRequests();
});

function fakePartnerCheckout($transactionResponse = null): void
{
    Http::fake([
        '*/customers*' => fn () => Http::response(['data' => [
            'id' => 'ctm_'.Str::lower(Str::random(26)),
            'name' => 'Test',
            'email' => 'member@example.test',
        ]], 201),
        '*/transactions' => $transactionResponse
            ?? Http::response(['data' => ['id' => 'txn_01partnercheckout000000000', 'status' => 'draft']], 201),
    ]);
}

function partnerMember($test, ?string $signupRef = 'partner_forum_cpa'): User
{
    $user = $test->createUser(['signup_ref' => $signupRef]);
    $test->actingAsUser($user);
    $test->createUserWorkspace($user);

    return $user;
}

function partnerBootstrap($test, string $family, string $interval, array $body = [])
{
    return $test->postJson(route('subscription.checkout-bootstrap', ['subscription' => $family, 'plan' => $interval]), $body);
}

function assertPartnerTransaction(?string $discountId): void
{
    if ($discountId === null) {
        Http::assertNotSent(fn ($request) => str_ends_with($request->url(), '/transactions'));

        return;
    }
    Http::assertSent(fn ($request) => $request->method() === 'POST'
        && str_ends_with($request->url(), '/transactions')
        && data_get($request->data(), 'discount_id') === $discountId);
}

it('opens a member\'s first checkout with the partner discount for the chosen interval', function (string $family, string $interval) {
    fakePartnerCheckout();
    $user = partnerMember($this);
    $yearly = $interval === 'yearly';
    $listValue = (float) config("plans.tiers.{$family}.price.{$interval}") * ($yearly ? 12 : 1);
    $percent = $yearly ? 10 : 30;

    $response = partnerBootstrap($this, $family, $interval)
        ->assertOk()
        ->assertJsonPath('transaction_id', 'txn_01partnercheckout000000000')
        ->assertJsonPath('price_id', "pri_test_{$family}_{$interval}_trial")
        ->assertJsonPath('discount', [
            'percent' => $percent,
            'kind' => 'partner',
            'payments' => $yearly ? 1 : 4,
            'interval' => $interval,
            'partner' => ['code' => 'partner_forum_cpa', 'name' => ['he' => 'פורום רואי חשבון', 'en' => 'Forum CPA']],
        ])
        ->assertJsonPath('custom_data.partner_discount', 'partner_forum_cpa')
        ->assertJsonMissingPath('custom_data.eligibility_discount');

    expect((float) $response->json('marketing_event.data.value'))->toBe(round($listValue * (100 - $percent) / 100, 2))
        ->and($response->getContent())->not->toContain('dsc_');

    Http::assertSent(fn ($request) => $request->method() === 'POST'
        && str_ends_with($request->url(), '/transactions')
        && data_get($request->data(), 'discount_id') === ($yearly ? PARTNER_YEARLY_DISCOUNT : PARTNER_MONTHLY_DISCOUNT)
        && data_get($request->data(), 'items') === [['price_id' => "pri_test_{$family}_{$interval}_trial", 'quantity' => 1]]
        && data_get($request->data(), 'customer_id') === $user->fresh()->customer->paddle_id
        && data_get($request->data(), 'custom_data.partner_discount') === 'partner_forum_cpa'
        && data_get($request->data(), 'checkout.url') === 'https://formy.test/redirect/checkout');
})->with(['lite', 'basic', 'pro'])->with(['monthly', 'yearly']);

it('takes the partner from the tab when the account has no partner signup_ref', function (?string $signupRef, string $tabRef) {
    fakePartnerCheckout();
    partnerMember($this, $signupRef);

    partnerBootstrap($this, 'basic', 'monthly', ['ref' => $tabRef])
        ->assertOk()
        ->assertJsonPath('discount.kind', 'partner')
        ->assertJsonPath('discount.partner.code', 'partner_forum_cpa');

    assertPartnerTransaction(PARTNER_MONTHLY_DISCOUNT);
})->with([
    'no signup_ref' => [null, 'partner_forum_cpa'],
    'a non-partner signup_ref' => ['home_hero', 'partner_forum_cpa'],
    'a tab ref in another case' => [null, 'Partner_Forum_CPA'],
]);

it('sells at list price when no configured partner applies', function (?string $signupRef, ?string $tabRef) {
    fakePartnerCheckout();
    partnerMember($this, $signupRef);

    partnerBootstrap($this, 'basic', 'monthly', array_filter(['ref' => $tabRef]))
        ->assertOk()
        ->assertJsonPath('transaction_id', null)
        ->assertJsonPath('discount', null)
        ->assertJsonMissingPath('custom_data.partner_discount');

    assertPartnerTransaction(null);
})->with([
    // Another partner credited the account at signup: its offer, and it has none.
    'another partner\'s signup_ref, forum tab' => ['partner_alpha', 'partner_forum_cpa'],
    'no ref at all' => [null, null],
    'a non-partner tab ref' => [null, 'home_hero'],
    'a malformed tab ref' => [null, 'partner_forum_cpa<script>'],
]);

it('gives an approved nonprofit or student their discount instead of the partner\'s', function () {
    fakePartnerCheckout();
    $user = partnerMember($this);
    DiscountEligibilityRequest::create([
        'user_id' => $user->id, 'type' => 'nonprofit', 'organization_name' => 'עמותת אור לילדים',
        'registration_number' => '580123456', 'status' => DiscountEligibilityRequest::STATUS_APPROVED, 'decided_at' => now(),
    ]);

    partnerBootstrap($this, 'pro', 'monthly')
        ->assertOk()
        ->assertJsonPath('discount', ['percent' => 50, 'kind' => 'nonprofit'])
        ->assertJsonPath('custom_data.eligibility_discount', 'nonprofit')
        ->assertJsonMissingPath('custom_data.partner_discount');

    assertPartnerTransaction('dsc_nonprofit_student_50');
});

it('offers the partner discount on the first subscription only', function () {
    fakePartnerCheckout();
    $user = partnerMember($this);
    $user->subscriptions()->create([
        'type' => 'default', 'paddle_id' => 'sub_'.Str::lower(Str::random(26)), 'status' => 'canceled',
        'ends_at' => now()->subMonth(),
    ]);

    partnerBootstrap($this, 'lite', 'yearly')
        ->assertOk()
        ->assertJsonPath('discount', null);

    assertPartnerTransaction(null);
});

it('sells at list price exactly as before when no partner discount is configured', function (?string $monthly) {
    fakePartnerCheckout();
    config([
        'pricing.partner_discounts.partner_forum_cpa.monthly.discount_id' => $monthly,
        'pricing.partner_discounts.partner_forum_cpa.yearly.discount_id' => null,
    ]);
    partnerMember($this);

    partnerBootstrap($this, 'basic', 'monthly', ['ref' => 'partner_forum_cpa'])
        ->assertOk()
        ->assertJsonPath('transaction_id', null)
        ->assertJsonPath('discount', null)
        ->assertJsonMissingPath('custom_data.partner_discount');

    assertPartnerTransaction(null);
})->with([
    'nothing configured' => [null],
    'a public code instead of an id' => ['PARTNER30'],
]);

it('sells the interval the partner has no discount for at list price', function () {
    fakePartnerCheckout();
    config(['pricing.partner_discounts.partner_forum_cpa.yearly.discount_id' => null]);
    partnerMember($this);

    partnerBootstrap($this, 'basic', 'yearly')
        ->assertOk()
        ->assertJsonPath('discount', null);

    assertPartnerTransaction(null);
});

it('does not fall back to the full price when Paddle refuses the partner discount', function () {
    fakePartnerCheckout(Http::response(['error' => ['code' => 'bad_request', 'detail' => 'discount not valid for items']], 400));
    partnerMember($this);

    partnerBootstrap($this, 'pro', 'monthly')
        ->assertStatus(502)
        ->assertJsonPath('message', trans('messages.subscription.checkout_unavailable'));
});

it('counts the partner checkout as a Meta purchase although Paddle reports it as API-created', function () {
    expect(\App\Service\Marketing\MetaConversions::isCheckoutOrigin(['origin' => 'api'], ['app' => 'formy', 'partner_discount' => 'partner_forum_cpa']))->toBeTrue()
        ->and(\App\Service\Marketing\MetaConversions::isCheckoutOrigin(['origin' => 'api'], ['app' => 'formy', 'partner_discount' => 'home_hero']))->toBeFalse()
        ->and(\App\Service\Marketing\MetaConversions::isCheckoutOrigin(['origin' => 'subscription_recurring'], ['app' => 'formy', 'partner_discount' => 'partner_forum_cpa']))->toBeFalse();
});

it('tells the plan modal the partner offer without a discount id', function () {
    partnerMember($this, 'home_hero');

    $this->getJson(route('subscription.partner-offer', ['ref' => 'partner_forum_cpa']))
        ->assertOk()
        ->assertJsonPath('offer', [
            'partner_code' => 'partner_forum_cpa',
            'name' => ['he' => 'פורום רואי חשבון', 'en' => 'Forum CPA'],
            'monthly' => ['percent' => 30, 'payments' => 4],
            'yearly' => ['percent' => 10, 'payments' => 1],
        ])
        ->assertDontSee('dsc_');

    $this->getJson(route('subscription.partner-offer'))->assertOk()->assertJsonPath('offer', null);
});

it('tells the plan modal nothing when the partner discount would not apply', function (string $case) {
    $user = partnerMember($this);
    match ($case) {
        'unconfigured' => config([
            'pricing.partner_discounts.partner_forum_cpa.monthly.discount_id' => null,
            'pricing.partner_discounts.partner_forum_cpa.yearly.discount_id' => null,
        ]),
        'pricing off' => config(['formy.pricing_enabled' => false]),
        'nonprofit' => DiscountEligibilityRequest::create([
            'user_id' => $user->id, 'type' => 'student', 'organization_name' => 'הטכניון',
            'status' => DiscountEligibilityRequest::STATUS_APPROVED, 'decided_at' => now(),
        ]),
        'subscribed' => $user->subscriptions()->create([
            'type' => 'default', 'paddle_id' => 'sub_'.Str::lower(Str::random(26)), 'status' => 'active',
        ]),
    };

    $this->getJson(route('subscription.partner-offer'))->assertOk()->assertJsonPath('offer', null);
})->with(['unconfigured', 'pricing off', 'nonprofit', 'subscribed']);

it('keeps the partner offer behind sign-in', function () {
    $this->getJson(route('subscription.partner-offer'))->assertUnauthorized();
});

it('caps checkout bootstraps per account, so a loop cannot spend Paddle\'s rate limit', function () {
    fakePartnerCheckout();
    $user = partnerMember($this);
    $limit = \App\Http\Controllers\SubscriptionController::CHECKOUT_BOOTSTRAPS_PER_MINUTE;

    for ($i = 0; $i < $limit; $i++) {
        partnerBootstrap($this, 'basic', 'monthly')->assertOk();
    }

    $response = partnerBootstrap($this, 'basic', 'monthly')
        ->assertStatus(429)
        ->assertJsonPath('message', trans('messages.subscription.checkout_too_many_attempts'));
    expect((int) $response->headers->get('Retry-After'))->toBeGreaterThan(0)->toBeLessThanOrEqual(60);

    // Only the allowed bootstraps reached Paddle's transactions endpoint.
    expect(collect(Http::recorded())->filter(fn ($pair) => str_ends_with($pair[0]->url(), '/transactions'))->count())->toBe($limit);

    // Another account is not held back by this one.
    $other = $this->createUser(['signup_ref' => 'partner_forum_cpa']);
    $this->createUserWorkspace($other);
    $this->actingAs($other);
    partnerBootstrap($this, 'basic', 'monthly')->assertOk();

    // The window passes.
    $this->travel(61)->seconds();
    $this->actingAs($user);
    partnerBootstrap($this, 'basic', 'monthly')->assertOk();
});
