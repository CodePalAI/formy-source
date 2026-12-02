<?php

use App\Models\User;
use App\Service\Partners\PartnerStatement;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Laravel\Paddle\Transaction;

/*
 * A partner's member discount credits the account that used it, as if it had
 * signed up through the partner's link, unless a partner link already credited
 * it at signup. The 24 months, refunds and exclusions are the signup rules.
 */

const FORUM_MONTHLY_DISCOUNT = 'dsc_01forummonthly000000000000';
const FORUM_YEARLY_DISCOUNT = 'dsc_01forumyearly0000000000000';

beforeEach(function () {
    $this->travelTo(CarbonImmutable::parse('2026-12-15T10:00:00+02:00'));
    config([
        'cashier.api_key' => 'pdl_sdbx_apikey_fixture',
        'cashier.sandbox' => true,
        'pricing.partner_discounts.partner_forum_cpa.monthly.discount_id' => FORUM_MONTHLY_DISCOUNT,
        'pricing.partner_discounts.partner_forum_cpa.yearly.discount_id' => FORUM_YEARLY_DISCOUNT,
    ]);
});

function forumAdjustments(array $adjustments = []): void
{
    Http::fake(['sandbox-api.paddle.com/adjustments*' => Http::response([
        'data' => $adjustments,
        'meta' => ['pagination' => ['per_page' => 50, 'has_more' => false]],
    ])]);
}

function forumAccount(?string $ref, string $created, array $attributes = []): User
{
    return User::factory()->create([
        'email' => Str::uuid().'@business-fixture.invalid', 'created_at' => $created, 'signup_ref' => $ref,
        ...$attributes,
    ]);
}

function forumPayment(User $user, string $billed, string $total, string $tax, ?string $discountId = null): Transaction
{
    return Transaction::query()->create([
        'billable_type' => $user->getMorphClass(), 'billable_id' => $user->getKey(),
        'paddle_id' => 'txn_'.Str::lower(Str::random(26)), 'status' => 'completed',
        'total' => $total, 'tax' => $tax, 'currency' => 'ILS', 'billed_at' => $billed, 'created_at' => $billed,
        'paddle_discount_id' => $discountId,
    ]);
}

function forumPartner(array $report): ?array
{
    return collect($report['partners'])->firstWhere('partner_code', 'partner_forum_cpa');
}

it('credits an account whose payment used the partner discount, from its first payment on', function () {
    forumAdjustments();
    // Signed up from the home page, then bought with the forum's code.
    $member = forumAccount('home_hero', '2026-10-20 08:00:00');
    forumPayment($member, '2026-11-02 09:00:00', '8260', '1260', FORUM_MONTHLY_DISCOUNT);
    // Later payments count too, with the discount over or not.
    forumPayment($member, '2026-12-02 09:00:00', '11800', '1800');
    $yearly = forumAccount(null, '2026-11-01 08:00:00');
    forumPayment($yearly, '2026-11-03 09:00:00', '106200', '16200', FORUM_YEARLY_DISCOUNT);
    // A payment with no partner discount credits nobody.
    forumPayment(forumAccount(null, '2026-10-01 08:00:00'), '2026-11-01 09:00:00', '11800', '1800');

    $forum = forumPartner(app(PartnerStatement::class)->report(PartnerStatement::month('2026-11')));

    expect($forum)->toMatchArray([
        'signups_in_month' => 1, 'signups_to_date' => 2,
        'payments_in_month' => 7000 + 90000, 'commission_in_month' => 19400,
    ])
        ->and(collect($forum['accounts'])->pluck('credited_by', 'account_id')->all())
        ->toBe([$member->id => 'discount', $yearly->id => 'discount'])
        ->and($forum['accounts'][0]['commission_until'])->toBe('2028-10-20T11:00:00+03:00');

    $december = forumPartner(app(PartnerStatement::class)->report(PartnerStatement::month('2026-12')));
    expect($december['payments_in_month'])->toBe(10000);
});

it('leaves an account a partner link credited at signup with that partner', function () {
    forumAdjustments();
    $other = forumAccount('partner_alpha', '2026-10-05 08:00:00');
    forumPayment($other, '2026-11-05 09:00:00', '8260', '1260', FORUM_MONTHLY_DISCOUNT);
    $own = forumAccount('partner_forum_cpa', '2026-10-06 08:00:00');
    forumPayment($own, '2026-11-06 09:00:00', '8260', '1260', FORUM_MONTHLY_DISCOUNT);

    $report = app(PartnerStatement::class)->report(PartnerStatement::month('2026-11'));
    $alpha = collect($report['partners'])->firstWhere('partner_code', 'partner_alpha');

    expect(array_column($alpha['accounts'], 'account_id'))->toBe([$other->id])
        ->and($alpha['accounts'][0]['credited_by'])->toBe('signup_ref')
        ->and(array_column(forumPartner($report)['accounts'], 'credited_by'))->toBe(['signup_ref']);
});

it('credits a subscription that carries the discount before its first payment', function () {
    forumAdjustments();
    $trial = forumAccount('home_hero', '2026-11-20 08:00:00');
    $trial->subscriptions()->create([
        'type' => 'default', 'paddle_id' => 'sub_'.Str::lower(Str::random(26)), 'status' => 'trialing',
        'paddle_discount_id' => FORUM_MONTHLY_DISCOUNT, 'created_at' => '2026-11-20 09:00:00',
    ]);

    $forum = forumPartner(app(PartnerStatement::class)->report(PartnerStatement::month('2026-11')));

    expect($forum)->toMatchArray(['signups_to_date' => 1, 'payments_in_month' => 0])
        ->and($forum['accounts'][0])->toMatchArray(['account_id' => $trial->id, 'credited_by' => 'discount']);
});

it('keeps the signup rules: the 24 months, refunds and excluded accounts', function () {
    // Signed up in 2024: the discount credits the account, but its payment
    // is past the 24 months from signup.
    $old = forumAccount(null, '2024-09-01 08:00:00');
    forumPayment($old, '2026-11-10 09:00:00', '8260', '1260', FORUM_MONTHLY_DISCOUNT);
    $blocked = forumAccount(null, '2026-10-01 08:00:00', ['blocked_at' => '2026-10-02 08:00:00']);
    forumPayment($blocked, '2026-11-10 09:00:00', '8260', '1260', FORUM_MONTHLY_DISCOUNT);
    $staff = forumAccount(null, '2026-10-01 08:00:00', ['email' => 'qa@example.test']);
    forumPayment($staff, '2026-11-10 09:00:00', '8260', '1260', FORUM_MONTHLY_DISCOUNT);
    $refunder = forumAccount(null, '2026-11-01 08:00:00');
    $refunded = forumPayment($refunder, '2026-11-11 09:00:00', '8260', '1260', FORUM_MONTHLY_DISCOUNT);
    forumAdjustments([[
        'id' => 'adj_'.Str::lower(Str::random(26)), 'action' => 'refund', 'type' => 'full', 'status' => 'approved',
        'transaction_id' => $refunded->paddle_id, 'currency_code' => 'ILS',
        'totals' => ['subtotal' => '7000', 'tax' => '1260', 'total' => '8260', 'currency_code' => 'ILS'],
        'created_at' => '2026-11-20T10:00:00Z', 'updated_at' => '2026-11-20T10:00:00Z',
    ]]);

    $forum = forumPartner(app(PartnerStatement::class)->report(PartnerStatement::month('2026-11')));

    expect($forum)->toMatchArray([
        'signups_to_date' => 2, 'excluded_accounts' => 2,
        'payments_in_month' => 14000, 'refunds_in_month' => 7000,
        'commission_base_in_month' => 0, 'commission_in_month' => 0,
    ]);
});

it('credits nobody by discount when no partner discount is configured, or an id is malformed', function (?string $configured) {
    forumAdjustments();
    config([
        'pricing.partner_discounts.partner_forum_cpa.monthly.discount_id' => $configured,
        'pricing.partner_discounts.partner_forum_cpa.yearly.discount_id' => null,
    ]);
    $member = forumAccount('home_hero', '2026-10-20 08:00:00');
    forumPayment($member, '2026-11-02 09:00:00', '8260', '1260', $configured ?? FORUM_MONTHLY_DISCOUNT);

    $report = app(PartnerStatement::class)->report(PartnerStatement::month('2026-11'));

    expect($report['partners'])->toBe([]);
})->with([
    'nothing configured' => [null],
    'a code, not an id' => ['PARTNER30'],
]);

it('exports how each account was credited as the last CSV column', function () {
    forumAdjustments();
    $member = forumAccount(null, '2026-10-20 08:00:00');
    forumPayment($member, '2026-11-02 09:00:00', '8260', '1260', FORUM_MONTHLY_DISCOUNT);

    $service = app(PartnerStatement::class);
    $csv = $service->csv($service->report(PartnerStatement::month('2026-11')));
    $lines = array_values(array_filter(explode("\n", trim($csv))));
    $header = str_getcsv($lines[0]);
    $account = collect($lines)->map(fn ($line) => str_getcsv($line))->first(fn ($row) => $row[0] === 'account');

    expect(end($header))->toBe('credited_by')
        ->and(end($account))->toBe('discount')
        ->and($csv)->not->toContain($member->email);
});
