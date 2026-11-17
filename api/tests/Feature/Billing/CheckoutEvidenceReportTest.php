<?php

use App\Models\AdminAuditLog;
use App\Models\User;
use App\Service\Audit\CheckoutEvidencePolicy;
use App\Service\Revenue\CheckoutEvidenceReport;
use App\Service\Revenue\RevenueMetricContract;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Laravel\Paddle\Transaction;

beforeEach(function () {
    Carbon::setTestNow('2026-09-05T12:00:00Z');
    config(['opnform.admin_emails' => [], 'opnform.moderator_emails' => [], 'opnform.template_editor_emails' => []]);
    Queue::fake();
    Http::preventStrayRequests();
});
afterEach(fn () => Carbon::setTestNow());

function checkoutReportUser(array $attributes = []): User
{
    return test()->createUser(array_merge(['email' => Str::uuid().'@billing.test', 'acquisition_channel' => 'organic'], $attributes));
}

function checkoutReportEvent(?User $user, string $attempt, string $action, array $properties = [], string $when = '2026-09-03T10:00:00Z'): AdminAuditLog
{
    $row = new AdminAuditLog([
        'category' => 'billing', 'action' => $action, 'actor_id' => $user?->id,
        'actor_type' => $user ? 'user' : 'guest', 'session_id' => 'synthetic-visitor',
        'status' => 'success',
        'meta' => [
            'reported_by' => 'client', 'properties' => array_merge([
                'checkout_contract' => CheckoutEvidencePolicy::CONTRACT, 'attempt_id' => $attempt,
                'provider' => 'paddle', 'flow' => 'new_subscription',
            ], $properties),
        ],
    ]);
    $row->created_at = Carbon::parse($when);
    $row->save();

    return $row;
}

function checkoutReportRecord(User $user, string $id, array $attributes = []): Transaction
{
    return Transaction::query()->create(array_merge([
        'paddle_id' => $id, 'billable_type' => $user->getMorphClass(), 'billable_id' => $user->id,
        'status' => 'completed', 'total' => '11800', 'tax' => '1800', 'currency' => 'ILS',
        'billed_at' => '2026-09-03T11:00:00Z',
    ], $attributes));
}

function checkoutReport(): array
{
    return app(CheckoutEvidenceReport::class)->report(Carbon::parse('2026-09-03T00:00:00Z'), Carbon::parse('2026-09-04T00:00:00Z'));
}

it('does not promote pricing, a success return, a browser callback or active access into payment', function () {
    $user = checkoutReportUser();
    checkoutReportEvent($user, (string) Str::uuid(), 'pricing.viewed');
    checkoutReportEvent($user, (string) Str::uuid(), 'checkout.return_viewed', ['return_status' => 'success']);
    $attempt = (string) Str::uuid();
    checkoutReportEvent($user, $attempt, 'checkout.open_requested');
    checkoutReportEvent($user, $attempt, 'checkout.opened');
    checkoutReportEvent($user, $attempt, 'checkout.completion_reported');
    $report = checkoutReport();
    expect($report['distinct_observations_in_window']['pricing.viewed'])->toBe(1)
        ->and($report['attempt_cohorts'][0]['requested_attempts'])->toBe(1)
        ->and($report['attempt_cohorts'][0]['browser_completion_attempts'])->toBe(1)
        ->and($report['attempt_cohorts'][0]['linked_completed_original_record_attempts'])->toBe(0)
        ->and($report['financial_outcomes'])->toBe(RevenueMetricContract::unavailableOutcomes())
        ->and($report['opened_to_settled_payment_rate']['value'])->toBeNull();
});

it('deduplicates stages and transaction entities but retains retries as distinct attempts', function () {
    $user = checkoutReportUser();
    $id = 'txn_'.str_repeat('a', 26);
    checkoutReportRecord($user, $id);
    foreach ([1, 2] as $retry) {
        $attempt = (string) Str::uuid();
        checkoutReportEvent($user, $attempt, 'checkout.open_requested');
        checkoutReportEvent($user, $attempt, 'checkout.opened', ['transaction_id' => $id]);
        checkoutReportEvent($user, $attempt, 'checkout.opened', ['transaction_id' => $id]);
    }
    $report = checkoutReport();
    expect($report['coverage']['duplicate_stage_rows'])->toBe(2)
        ->and($report['attempt_cohorts'][0]['opened_attempts'])->toBe(2)
        ->and($report['linked_original_records'][0]['records'])->toBe(1)
        ->and($report['linked_original_records'][0]['original_total_minor_units'])->toBe('11800');
});

it('rejects wrong polymorphic owners and excludes shared-attempt identity collisions', function () {
    $user = checkoutReportUser();
    $other = checkoutReportUser();
    $wrongOwner = 'txn_'.str_repeat('b', 26);
    $wrongMorph = 'txn_'.str_repeat('c', 26);
    checkoutReportRecord($other, $wrongOwner);
    checkoutReportRecord($user, $wrongMorph, ['billable_type' => App\Models\Workspace::class]);
    foreach ([$wrongOwner, $wrongMorph] as $id) {
        $attempt = (string) Str::uuid();
        checkoutReportEvent($user, $attempt, 'checkout.open_requested');
        checkoutReportEvent($user, $attempt, 'checkout.opened', ['transaction_id' => $id]);
    }
    $collision = (string) Str::uuid();
    checkoutReportEvent($user, $collision, 'checkout.open_requested');
    checkoutReportEvent($other, $collision, 'checkout.opened');
    $report = checkoutReport();
    expect($report['coverage']['wrong_billable_attempts'])->toBe(2)
        ->and($report['coverage']['identity_or_context_collision_groups'])->toBe(1)
        ->and($report['linked_original_records'])->toBe([]);
});

it('preserves original negative and zero amounts by source status and currency without cash promotion', function () {
    $user = checkoutReportUser();
    foreach ([
        ['ILS', '-120', 'completed'], ['ILS', '0', 'completed'], ['USD', '500', 'completed'],
        ['JPY', '100', 'billed'], ['ILS', 'invalid', 'completed'],
    ] as [$currency, $total, $status]) {
        $id = 'txn_'.Str::lower(Str::random(26));
        checkoutReportRecord($user, $id, ['currency' => $currency, 'total' => $total, 'status' => $status]);
        $attempt = (string) Str::uuid();
        checkoutReportEvent($user, $attempt, 'checkout.open_requested');
        checkoutReportEvent($user, $attempt, 'checkout.opened', ['transaction_id' => $id]);
    }
    $groups = collect(checkoutReport()['linked_original_records'])->keyBy(fn ($group) => $group['status'].':'.$group['currency']);
    expect($groups['completed:ILS']['amount_signs'])->toBe(['positive' => 0, 'zero' => 1, 'negative' => 1, 'unknown' => 1])
        ->and($groups['completed:ILS']['original_total_minor_units'])->toBeNull()
        ->and($groups['completed:USD']['original_total_minor_units'])->toBe('500')
        ->and($groups['billed:JPY']['original_total_minor_units'])->toBe('100');
});

it('uses observed follow-up and a precise maturity boundary rather than browser-close abandonment', function () {
    $user = checkoutReportUser();
    $attempt = (string) Str::uuid();
    checkoutReportEvent($user, $attempt, 'checkout.open_requested');
    checkoutReportEvent($user, $attempt, 'checkout.opened');
    checkoutReportEvent($user, $attempt, 'checkout.closed');
    Carbon::setTestNow('2026-09-04T09:59:59Z');
    expect(checkoutReport()['attempt_cohorts'][0]['mature_opened_without_observed_completion'])->toBe(0);
    Carbon::setTestNow('2026-09-04T10:00:00Z');
    expect(checkoutReport()['attempt_cohorts'][0]['mature_opened_without_observed_completion'])->toBe(1);
    checkoutReportEvent($user, $attempt, 'checkout.completion_reported', [], '2026-09-04T10:00:00Z');
    expect(checkoutReport()['attempt_cohorts'][0]['mature_opened_without_observed_completion'])->toBe(0);
});

it('partitions guests, excluded actors, maintenance and unobserved transaction joins', function () {
    $staff = checkoutReportUser(['email' => 'operator@formy.co.il']);
    checkoutReportEvent($staff, (string) Str::uuid(), 'checkout.open_requested');
    checkoutReportEvent(null, (string) Str::uuid(), 'checkout.open_requested');
    checkoutReportEvent(checkoutReportUser(), (string) Str::uuid(), 'checkout.open_requested', [
        'flow' => 'payment_method_update', 'transaction_id' => 'txn_'.str_repeat('z', 26),
    ]);
    $report = checkoutReport();
    expect($report['coverage']['excluded_actor_groups'])->toBe(1)
        ->and($report['coverage']['guest_groups'])->toBe(1)
        ->and($report['coverage']['unmatched_transaction_attempts'])->toBe(1)
        ->and($report['attempt_cohorts'][1]['original_acquisition_channel'])->toBe('organic')
        ->and($report['attempt_cohorts'][1]['flow'])->toBe('payment_method_update');
    expect(json_encode($report))->not->toContain('@', 'txn_', 'attempt_id', 'synthetic-visitor');
    Http::assertNothingSent();
});

it('groups attempts by the reported acquisition channel, including stored AI-assistant first touches', function () {
    $legacyChatGpt = checkoutReportUser(['acquisition_channel' => 'social', 'first_utm_source' => 'chatgpt.com']);
    $perplexity = checkoutReportUser(['acquisition_channel' => 'referral', 'first_referrer_domain' => 'perplexity.ai']);
    $paid = checkoutReportUser(['acquisition_channel' => 'paid', 'first_utm_source' => 'chatgpt.com', 'first_utm_medium' => 'cpc']);
    foreach ([$legacyChatGpt, $perplexity, $paid] as $user) {
        checkoutReportEvent($user, (string) Str::uuid(), 'checkout.open_requested');
    }

    $channels = collect(checkoutReport()['attempt_cohorts'])
        ->mapWithKeys(fn ($cohort) => [$cohort['original_acquisition_channel'] => $cohort['requested_attempts']])
        ->all();
    expect($channels)->toBe(['ai_assistant' => 2, 'paid' => 1]);
});

it('prints a read-only aggregate command and rejects incomplete or invalid bounds', function () {
    expect(Artisan::call('formy:checkout-evidence', [
        '--from' => '2026-09-03T00:00:00Z', '--to' => '2026-09-04T00:00:00Z',
    ]))->toBe(0);
    expect(json_decode(Artisan::output(), true)['financial_contract_version'])->toBe(RevenueMetricContract::VERSION);
    expect(Artisan::call('formy:checkout-evidence', ['--from' => '2026-09-03T00:00:00Z']))->toBe(2);
    Http::assertNothingSent();
});

it('refuses more than twenty thousand source rows rather than returning partial evidence', function () {
    $row = [
        'category' => 'billing', 'action' => 'checkout.viewed', 'actor_type' => 'guest',
        'status' => 'success', 'created_at' => '2026-09-03 10:00:00', 'meta' => '{}',
    ];
    foreach (array_chunk(array_fill(0, 20001, $row), 100) as $batch) {
        DB::table('admin_audit_logs')->insert($batch);
    }
    expect(fn () => checkoutReport())->toThrow(RuntimeException::class, 'no partial report was returned');
    Http::assertNothingSent();
});

it('rejects invalid report horizons and future or excessively old observation windows', function (string $from, string $to, int $hours) {
    expect(fn () => app(CheckoutEvidenceReport::class)->report(Carbon::parse($from), Carbon::parse($to), $hours))
        ->toThrow(InvalidArgumentException::class);
})->with([
    ['2026-09-03T00:00:00Z', '2026-09-04T00:00:00Z', 0],
    ['2026-09-03T00:00:00Z', '2026-09-04T00:00:00Z', 721],
    ['2026-09-03T00:00:00Z', '2026-09-06T00:00:00Z', 24],
    ['2026-05-01T00:00:00Z', '2026-09-04T00:00:00Z', 24],
    ['2026-09-04T00:00:00Z', '2026-09-03T00:00:00Z', 24],
]);
