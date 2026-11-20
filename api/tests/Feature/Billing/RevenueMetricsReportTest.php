<?php

use App\Models\User;
use App\Service\Admin\AdminSubscriptionService;
use App\Service\Revenue\RevenueMetricContract;
use App\Service\Revenue\RevenueMetricsReport;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Laravel\Paddle\Transaction;

beforeEach(function () {
    Carbon::setTestNow(Carbon::parse('2026-09-05T12:00:00Z'));
    config([
        'opnform.admin_emails' => [],
        'opnform.moderator_emails' => [],
        'opnform.template_editor_emails' => [],
        'opnform.extra_pro_users_emails' => [],
        'cashier.webhook_secret' => 'synthetic-webhook-secret',
    ]);
    Queue::fake();
    Http::preventStrayRequests();
    Http::fake();
});

afterEach(function () {
    Carbon::setTestNow();
});

function revenueFixtureUser(string $name, array $overrides = []): User
{
    return test()->createUser(array_merge([
        'email' => $name.'@billing.test',
        'created_at' => now()->subDays(60),
    ], $overrides));
}

function revenueFixtureTransaction(User $user, array $overrides = []): Transaction
{
    return Transaction::query()->create(array_merge([
        'billable_type' => $user->getMorphClass(),
        'billable_id' => $user->getKey(),
        'paddle_id' => 'txn_'.Str::lower(Str::random(26)),
        'status' => 'completed',
        'total' => '11800',
        'tax' => '1800',
        'currency' => 'ILS',
        'billed_at' => now()->subDay(),
        'created_at' => now()->subDay(),
    ], $overrides));
}

function revenueFixtureSubscription(User $user, array $overrides = [])
{
    return $user->subscriptions()->create(array_merge([
        'paddle_id' => 'sub_'.Str::lower(Str::random(26)),
        'type' => 'default',
        'status' => 'active',
    ], $overrides));
}

function postRevenueFixtureWebhook(string $eventId, array $data): void
{
    $body = json_encode(['event_id' => $eventId, 'event_type' => 'transaction.completed', 'data' => $data]);
    $time = time();
    $signature = 'ts='.$time.';h1='.hash_hmac('sha256', $time.':'.$body, 'synthetic-webhook-secret');
    test()->call('POST', '/paddle/webhook', [], [], [], [
        'CONTENT_TYPE' => 'application/json', 'HTTP_PADDLE_SIGNATURE' => $signature,
    ], $body)->assertOk();
}

it('separates historical record accounts from active, unpaid, trial and granted access', function () {
    $paid = revenueFixtureUser('positive');
    revenueFixtureTransaction($paid);
    revenueFixtureTransaction($paid);
    revenueFixtureSubscription($paid);
    revenueFixtureSubscription($paid);
    revenueFixtureSubscription(revenueFixtureUser('unpaid'));
    revenueFixtureSubscription(revenueFixtureUser('trial'), ['status' => 'trialing']);
    $grant = revenueFixtureUser('manual');
    app(AdminSubscriptionService::class)->grantPro($grant, 10);
    $this->startSignatureTrial(revenueFixtureUser('apptrial'));
    $canceled = revenueFixtureUser('canceled');
    revenueFixtureSubscription($canceled, ['status' => 'canceled', 'ends_at' => now()->subDay()]);
    revenueFixtureTransaction($canceled);
    $license = revenueFixtureUser('license');
    $license->licenses()->create(['license_key' => 'synthetic', 'license_provider' => 'test', 'status' => 'active', 'meta' => ['tier' => 1]]);
    $configured = revenueFixtureUser('configured');
    config(['opnform.extra_pro_users_emails' => [$configured->email]]);

    $report = app(RevenueMetricsReport::class)->report();
    $access = $report['subscription_entitlements'];
    expect($report['transactions']['historical_positive_completed_transaction_accounts'])->toBe(2)
        ->and($report['transactions']['observed_completed_rows'])->toBe(3)
        ->and($access['active_paddle_accounts'])->toBe(2)
        ->and($access['active_paddle_accounts_with_historical_positive_record'])->toBe(1)
        ->and($access['active_paddle_accounts_without_historical_positive_record'])->toBe(1)
        ->and($access['active_license_accounts'])->toBe(1)
        ->and($access['configured_access_grant_accounts'])->toBe(1)
        ->and($access['account_groups_overlap'])->toBeTrue();
    $groups = collect($access['by_source_and_status'])->keyBy(fn ($row) => $row['source'].':'.$row['status']);
    expect($groups['paddle:active']['rows'])->toBe(3)
        ->and($groups['paddle:active']['accounts'])->toBe(2)
        ->and($groups['paddle:trialing']['accounts'])->toBe(1)
        ->and($groups['manual_grant:active']['accounts'])->toBe(1)
        ->and($groups['app_trial:active']['accounts'])->toBe(1);
    Http::assertNothingSent();
});

it('uses the same eligible owners and reconciles disjoint exclusions without exposing identities', function () {
    $eligible = revenueFixtureUser('eligible');
    $staff = revenueFixtureUser('staff');
    $blocked = revenueFixtureUser('blocked', ['blocked_at' => now()]);
    $internal = revenueFixtureUser('internal', ['email' => 'person@formy.co.il']);
    $example = revenueFixtureUser('example', ['email' => 'person@example.test']);
    config(['opnform.admin_emails' => [strtoupper($staff->email), $blocked->email]]);
    foreach ([$eligible, $staff, $blocked, $internal, $example] as $user) {
        revenueFixtureTransaction($user);
        revenueFixtureSubscription($user);
    }
    revenueFixtureTransaction($eligible, ['billable_type' => App\Models\Workspace::class]);
    revenueFixtureTransaction($eligible, ['billable_id' => 9999999]);
    revenueFixtureSubscription($eligible)->forceFill(['billable_type' => App\Models\Workspace::class])->save();
    revenueFixtureSubscription($eligible)->forceFill(['billable_id' => 9999999])->save();

    $report = app(RevenueMetricsReport::class)->report();
    expect($report['population'])->toBe([
        'accounts' => 5, 'eligible_accounts' => 1, 'excluded_accounts' => 4,
        'excluded_by_first_reason' => ['blocked' => 1, 'configured_staff' => 1, 'internal_or_example_domain' => 2],
    ]);
    expect($report['transactions'])->toMatchArray([
        'source_rows' => 7, 'eligible_owner_rows' => 1, 'excluded_owner_rows' => 4,
        'unmatched_or_non_user_rows' => 2, 'historical_positive_completed_transaction_accounts' => 1,
    ]);
    expect($report['subscription_entitlements'])->toMatchArray([
        'source_rows' => 7, 'eligible_owner_rows' => 1, 'excluded_owner_rows' => 4,
        'unmatched_or_non_user_rows' => 2,
    ]);
    $json = json_encode($report);
    foreach (['@', 'paddle_id', 'billable_id', 'positive_account_ids', 'txn_', 'sub_'] as $private) {
        expect($json)->not->toContain($private);
    }
});

it('normalizes configured roles and exact exclusion domains without excluding lookalike domains', function (string $email, string $staffKey, bool $eligible) {
    $user = revenueFixtureUser('eligibility', ['email' => $email]);
    config(['opnform.'.$staffKey => [' ROLE@BUSINESS.TEST ']]);
    revenueFixtureTransaction($user);
    revenueFixtureSubscription($user);
    $report = app(RevenueMetricsReport::class)->report();
    expect($report['population']['eligible_accounts'])->toBe((int) $eligible)
        ->and($report['transactions']['eligible_owner_rows'])->toBe((int) $eligible)
        ->and($report['subscription_entitlements']['eligible_owner_rows'])->toBe((int) $eligible);
})->with([
    [' person@EXAMPLE.COM ', 'admin_emails', false],
    [' person@EXAMPLE.TEST ', 'admin_emails', false],
    [' person@FORMY.CO.IL ', 'admin_emails', false],
    [' person@CODEPAL.AI ', 'admin_emails', false],
    ['role@business.test', 'admin_emails', false],
    ['role@business.test', 'moderator_emails', false],
    ['role@business.test', 'template_editor_emails', false],
    ['person@sub.example.com', 'admin_emails', true],
    ['person@example.com.business.test', 'admin_emails', true],
]);

it('retains signed original amounts and taxes separately for each currency', function () {
    $user = revenueFixtureUser('money');
    revenueFixtureTransaction($user);
    revenueFixtureTransaction($user, ['total' => '-1180', 'tax' => '-180']);
    revenueFixtureTransaction($user, ['total' => '0', 'tax' => '0']);
    revenueFixtureTransaction($user, ['total' => '100', 'tax' => '0', 'currency' => 'USD']);
    revenueFixtureTransaction($user, ['total' => '100', 'tax' => '0', 'currency' => 'JPY']);
    revenueFixtureTransaction($user, ['total' => '900', 'tax' => '0', 'status' => 'billed']);
    revenueFixtureTransaction($user, ['total' => '900', 'tax' => '0', 'status' => 'paid']);

    $transactions = app(RevenueMetricsReport::class)->report()['transactions'];
    $money = collect($transactions['original_amounts_by_currency'])->keyBy('currency');
    expect($transactions['observed_completed_rows'])->toBe(5)
        ->and($transactions['other_status_rows'])->toBe(2)
        ->and($transactions['amount_signs'])->toBe(['positive' => 3, 'zero' => 1, 'negative' => 1, 'unknown' => 0])
        ->and($money['ILS']['total_including_tax'])->toBe('10620')
        ->and($money['ILS']['tax'])->toBe('1620')
        ->and($money['ILS']['total_excluding_tax'])->toBe('9000')
        ->and($money['JPY']['total_including_tax'])->toBe('100')
        ->and($money['USD']['total_including_tax'])->toBe('100');
});

it('withholds affected monetary totals for decimal, malformed, overflow or invalid currency records', function () {
    $user = revenueFixtureUser('invalid-money');
    revenueFixtureTransaction($user, ['total' => '12.50']);
    revenueFixtureTransaction($user, ['total' => 'not-money']);
    revenueFixtureTransaction($user, ['total' => (string) PHP_INT_MAX, 'tax' => '0', 'currency' => 'USD']);
    revenueFixtureTransaction($user, ['total' => '1', 'tax' => '0', 'currency' => 'USD']);
    revenueFixtureTransaction($user, ['currency' => 'BAD']);
    $transactions = app(RevenueMetricsReport::class)->report()['transactions'];
    $money = collect($transactions['original_amounts_by_currency'])->keyBy('currency');

    expect($money['ILS']['total_including_tax'])->toBeNull()
        ->and($money['ILS']['reason'])->toBe('invalid_minor_unit_values')
        ->and($money['USD']['total_including_tax'])->toBeNull()
        ->and($money['USD']['reason'])->toBe('integer_sum_overflow')
        ->and($transactions['invalid_currency_rows'])->toBe(1)
        ->and($transactions['amount_shapes']['decimal_numeric'])->toBe(1)
        ->and($transactions['amount_shapes']['malformed'])->toBe(1);
});

it('keeps current local status distinct from derived stale or ending access without mutating it', function () {
    $user = revenueFixtureUser('stale');
    $stale = revenueFixtureSubscription($user, ['ends_at' => now()->subDay()]);
    revenueFixtureSubscription($user, ['ends_at' => now()->addDay()]);
    $report = app(RevenueMetricsReport::class)->report();
    expect($report['subscription_entitlements']['active_paddle_accounts'])->toBe(1)
        ->and($report['subscription_entitlements']['stale_live_rows'])->toBe(1)
        ->and($report['subscription_entitlements']['by_derived_state'])->toBe(['canceling' => 1, 'ended' => 1])
        ->and($stale->fresh()->status)->toBe('active');
});

it('uses half-open signup bounds and mature denominators without inventing fixed-horizon payments', function () {
    $from = now()->subDays(30);
    $to = now()->subDays(5);
    $atStart = revenueFixtureUser('start', ['created_at' => $from]);
    revenueFixtureTransaction($atStart);
    revenueFixtureUser('mature-seven', ['created_at' => now()->subDays(7)]);
    revenueFixtureUser('immature', ['created_at' => now()->subDays(6)]);
    revenueFixtureUser('at-end', ['created_at' => $to]);
    revenueFixtureTransaction($atStart, ['billed_at' => now()->addDay()]);
    $report = app(RevenueMetricsReport::class)->report($from, $to);
    $cohort = $report['signup_cohort'];
    expect($cohort['accounts'])->toBe(3)
        ->and($cohort['d7']['mature_accounts'])->toBe(2)
        ->and($cohort['d30']['mature_accounts'])->toBe(1)
        ->and($cohort['historical_positive_completed_transaction_accounts_as_of'])->toBe(1)
        ->and($cohort['d7']['captured_payment_accounts']['value'])->toBeNull()
        ->and($cohort['d30']['retained_paying_rate']['value'])->toBeNull()
        ->and($report['transactions']['future_or_missing_time_rows'])->toBe(1);
});

it('withholds cash outcomes even when completed webhooks describe credits, refunds and disputes', function (string $action, string $status, string $capture) {
    $user = revenueFixtureUser('financial-state');
    $customer = $user->customer()->create(['paddle_id' => 'ctm_'.str_repeat('a', 26)]);
    postRevenueFixtureWebhook('evt_financial_state', [
        'id' => 'txn_'.str_repeat('b', 26), 'customer_id' => $customer->paddle_id,
        'subscription_id' => null, 'invoice_number' => null, 'status' => 'completed',
        'currency_code' => 'ILS', 'billed_at' => now()->toIso8601String(),
        'details' => ['totals' => [
            'total' => '11800', 'tax' => '1800',
            'credit' => $action === 'credit' ? '11800' : '0',
            'grand_total' => $action === 'credit' ? '0' : '11800',
        ]],
        'payments' => $capture === '0' ? [] : [[
            'payment_attempt_id' => 'synthetic-attempt', 'status' => 'captured',
            'amount' => $capture, 'captured_at' => now()->toIso8601String(),
        ]],
        'adjustments' => $action === 'none' ? [] : [[
            'id' => 'adj_'.str_repeat('c', 26), 'action' => $action, 'status' => $status,
            'totals' => ['total' => '11800', 'tax' => '1800'],
        ]],
    ]);
    $report = app(RevenueMetricsReport::class)->report();
    expect($report['transactions']['historical_positive_completed_transaction_accounts'])->toBe(1)
        ->and($report['transactions']['original_amounts_by_currency'][0]['total_including_tax'])->toBe('11800')
        ->and($report['financial_outcomes'])->toBe(RevenueMetricContract::unavailableOutcomes());
})->with([
    'captured' => ['none', 'approved', '11800'],
    'full credit without capture' => ['credit', 'approved', '0'],
    'pending refund' => ['refund', 'pending_approval', '11800'],
    'approved refund' => ['refund', 'approved', '11800'],
    'rejected refund' => ['refund', 'rejected', '11800'],
    'chargeback' => ['chargeback', 'approved', '11800'],
    'chargeback warning' => ['chargeback_warning', 'approved', '11800'],
    'reversed chargeback' => ['chargeback_reverse', 'approved', '11800'],
]);

it('deduplicates repeated completed webhooks and repeated transaction entities', function () {
    $user = revenueFixtureUser('webhook');
    $customer = $user->customer()->create(['paddle_id' => 'ctm_'.str_repeat('a', 26)]);
    $data = [
        'id' => 'txn_'.str_repeat('b', 26), 'customer_id' => $customer->paddle_id,
        'subscription_id' => null, 'invoice_number' => null, 'status' => 'completed',
        'details' => ['totals' => ['total' => '11800', 'tax' => '1800']],
        'currency_code' => 'ILS', 'billed_at' => now()->toIso8601String(),
    ];
    foreach (['evt_first', 'evt_first', 'evt_same_transaction'] as $eventId) {
        postRevenueFixtureWebhook($eventId, $data);
    }
    $report = app(RevenueMetricsReport::class)->report();
    expect($report['transactions']['source_rows'])->toBe(1)
        ->and($report['transactions']['historical_positive_completed_transaction_accounts'])->toBe(1)
        ->and($report['transactions']['original_amounts_by_currency'][0]['total_including_tax'])->toBe('11800');
});

it('only reads local data and prints a parseable aggregate CLI contract', function () {
    revenueFixtureTransaction(revenueFixtureUser('read-only'));
    DB::flushQueryLog();
    DB::enableQueryLog();
    $exit = Artisan::call('formy:revenue-metrics');
    $queries = DB::getQueryLog();
    DB::disableQueryLog();
    $output = json_decode(Artisan::output(), true, flags: JSON_THROW_ON_ERROR);
    expect($exit)->toBe(0)
        ->and($output['contract_version'])->toBe(RevenueMetricContract::VERSION)
        ->and($output['financial_outcomes']['net_mrr']['value'])->toBeNull();
    foreach ($queries as $query) {
        expect(strtolower(ltrim($query['query'])))->toStartWith('select');
    }
    Http::assertNothingSent();
});

it('prints the Paddle diagnostic contract without claiming billed invoices are completed sessions', function () {
    app()->instance(App\Service\PaddleCheckoutFunnel::class, new App\Service\PaddleCheckoutFunnel(fn () => [
        'data' => [[
            'id' => 'txn_synthetic', 'status' => 'billed', 'custom_data' => ['app' => 'formy'],
        ]],
        'meta' => ['pagination' => ['has_more' => false]],
    ]));
    expect(Artisan::call('formy:paddle-checkout-funnel'))->toBe(0);
    $output = json_decode(Artisan::output(), true, flags: JSON_THROW_ON_ERROR);
    expect($output['contract_version'])->toBe('paddle-transaction-status-v2')
        ->and($output['billed_records'])->toBe(1)
        ->and($output['completed_records'])->toBe(0)
        ->and($output['checkout_conversion_rate']['value'])->toBeNull()
        ->and($output)->not->toHaveKey('sessions');
    Http::assertNothingSent();
});

it('rejects invalid bounds instead of issuing a misleading empty report', function (array $options) {
    expect(Artisan::call('formy:revenue-metrics', $options))->toBe(2);
})->with([
    [['--from' => '2026-09-01T00:00:00Z']],
    [['--from' => '2026-02-31T00:00:00Z', '--to' => '2026-03-02T00:00:00Z']],
    [['--from' => '2026-09-02T00:00:00Z', '--to' => '2026-09-01T00:00:00Z']],
    [['--from' => '2026-09-01T00:00:00Z', '--to' => '2027-09-01T00:00:00Z']],
    [['--from' => '2026-09-01', '--to' => '2026-09-02']],
    [['--from' => '2026-09-01T00:00:00+24:00', '--to' => '2026-09-02T00:00:00Z']],
    [['--from' => '2026-09-01T00:00:00+00:99', '--to' => '2026-09-02T00:00:00Z']],
]);

it('normalizes valid offset bounds to UTC without moving the signup window', function () {
    revenueFixtureUser('at-start', ['created_at' => Carbon::parse('2026-09-01T00:00:00Z')]);
    revenueFixtureUser('at-end', ['created_at' => Carbon::parse('2026-09-02T00:00:00Z')]);
    expect(Artisan::call('formy:revenue-metrics', [
        '--from' => '2026-09-01T03:00:00+03:00', '--to' => '2026-09-02T03:00:00+03:00',
    ]))->toBe(0);
    $cohort = json_decode(Artisan::output(), true, flags: JSON_THROW_ON_ERROR)['signup_cohort'];
    expect($cohort['signup_from'])->toBe('2026-09-01T00:00:00+00:00')
        ->and($cohort['signup_to_exclusive'])->toBe('2026-09-02T00:00:00+00:00')
        ->and($cohort['accounts'])->toBe(1)
        ->and($cohort['d7']['mature_accounts'])->toBe(0)
        ->and($cohort['d30']['mature_accounts'])->toBe(0)
        ->and($cohort['d30']['retained_paying_rate']['value'])->toBeNull();
});
