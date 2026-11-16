<?php

use App\Service\Costs\CheckResult;
use App\Service\Costs\CostEvaluator;
use App\Service\Costs\CostStatus;
use Carbon\CarbonImmutable;

/*
 * /admin/costs: how one check is judged. Pure, so the page, the alerts and
 * these tests always agree.
 */

function costThresholds(array $overrides = []): array
{
    return array_merge([
        'runway_low_days' => 14,
        'runway_critical_days' => 5,
        'quota_low_percent' => 80,
        'quota_critical_percent' => 95,
    ], $overrides);
}

it('judges a prepaid balance by its floors and its runway', function () {
    $floors = costThresholds(['low_balance' => 25, 'critical_balance' => 5]);

    $ok = CostEvaluator::evaluate('prepaid', new CheckResult(balance: 300.0, balanceUnit: 'USD'), $floors, 10.0);
    expect($ok['status'])->toBe(CostStatus::OK)
        ->and($ok['runway_days'])->toBe(30.0);

    $low = CostEvaluator::evaluate('prepaid', new CheckResult(balance: 100.0), $floors, 10.0);
    expect($low['status'])->toBe(CostStatus::LOW)
        ->and($low['reasons'])->toBe([CostEvaluator::REASON_RUNWAY_LOW]);

    $critical = CostEvaluator::evaluate('prepaid', new CheckResult(balance: 40.0), $floors, 10.0);
    expect($critical['status'])->toBe(CostStatus::CRITICAL)
        ->and($critical['reasons'])->toBe([CostEvaluator::REASON_RUNWAY_CRITICAL]);

    $belowLow = CostEvaluator::evaluate('prepaid', new CheckResult(balance: 20.0), $floors, null);
    expect($belowLow['status'])->toBe(CostStatus::LOW)
        ->and($belowLow['reasons'])->toBe([CostEvaluator::REASON_BALANCE_LOW])
        ->and($belowLow['runway_days'])->toBeNull();

    $belowCritical = CostEvaluator::evaluate('prepaid', new CheckResult(balance: 4.0), $floors, null);
    expect($belowCritical['status'])->toBe(CostStatus::CRITICAL)
        ->and($belowCritical['reasons'])->toBe([CostEvaluator::REASON_BALANCE_CRITICAL]);

    $empty = CostEvaluator::evaluate('prepaid', new CheckResult(balance: -0.5), $floors, 10.0);
    expect($empty['status'])->toBe(CostStatus::CRITICAL)
        ->and($empty['reasons'])->toContain(CostEvaluator::REASON_EXHAUSTED);
});

it('prefers the burn a provider reports over the one from history', function () {
    $result = new CheckResult(balance: 100.0, spendPerDay: 25.0);

    $evaluation = CostEvaluator::evaluate('prepaid', $result, costThresholds(), 1.0);

    expect($evaluation['burn_per_day'])->toBe(25.0)
        ->and($evaluation['runway_days'])->toBe(4.0)
        ->and($evaluation['status'])->toBe(CostStatus::CRITICAL);
});

it('judges quotas by the share used', function () {
    $at = fn (float $used) => CostEvaluator::evaluate('quota', new CheckResult(quotaUsed: $used, quotaLimit: 1000.0), costThresholds());

    expect($at(500)['status'])->toBe(CostStatus::OK)
        ->and($at(500)['quota_percent'])->toBe(50.0)
        ->and($at(800)['status'])->toBe(CostStatus::LOW)
        ->and($at(800)['reasons'])->toBe([CostEvaluator::REASON_QUOTA_LOW])
        ->and($at(950)['status'])->toBe(CostStatus::CRITICAL)
        ->and($at(1200)['quota_percent'])->toBe(120.0);

    // A quota with no limit (IPinfo Lite) only counts.
    $unlimited = CostEvaluator::evaluate('free_quota', new CheckResult(quotaUsed: 1_000_000.0), costThresholds());
    expect($unlimited['status'])->toBe(CostStatus::OK)
        ->and($unlimited['quota_percent'])->toBeNull();
});

it('judges postpaid spend against the monthly budget', function () {
    $budget = costThresholds(['monthly_budget' => 250]);

    expect(CostEvaluator::evaluate('postpaid', new CheckResult(spendMtd: 100.0, spendForecast: 200.0), $budget)['status'])->toBe(CostStatus::OK);

    $forecast = CostEvaluator::evaluate('postpaid', new CheckResult(spendMtd: 150.0, spendForecast: 300.0), $budget);
    expect($forecast['status'])->toBe(CostStatus::LOW)
        ->and($forecast['reasons'])->toBe([CostEvaluator::REASON_FORECAST_OVER_BUDGET]);

    $over = CostEvaluator::evaluate('postpaid', new CheckResult(spendMtd: 260.0, spendForecast: 400.0), $budget);
    expect($over['status'])->toBe(CostStatus::CRITICAL)
        ->and($over['reasons'])->toBe([CostEvaluator::REASON_BUDGET_EXCEEDED]);

    // No budget, no verdict on spend.
    expect(CostEvaluator::evaluate('postpaid', new CheckResult(spendMtd: 9999.0), costThresholds())['status'])->toBe(CostStatus::OK);
});

it('lets an adapter signal what the numbers do not show, and keeps the worst', function () {
    $signal = new CheckResult(quotaUsed: 10.0, quotaLimit: 1000.0, signals: ['account_shutdown' => CheckResult::LEVEL_CRITICAL, 'sandbox' => CheckResult::LEVEL_LOW]);

    $evaluation = CostEvaluator::evaluate('quota', $signal, costThresholds());

    expect($evaluation['status'])->toBe(CostStatus::CRITICAL)
        ->and($evaluation['reasons'])->toBe(['account_shutdown', 'sandbox']);
});

it('reports a failed check as an error and a missing key as setup, whatever else it carries', function () {
    expect(CostEvaluator::evaluate('prepaid', CheckResult::error('unauthorized'), costThresholds())['status'])->toBe(CostStatus::ERROR)
        ->and(CostEvaluator::evaluate('postpaid', CheckResult::setupNeeded('iam_permission_missing'), costThresholds())['status'])->toBe(CostStatus::SETUP)
        ->and(CostEvaluator::evaluate('quota', new CheckResult(), costThresholds())['status'])->toBe(CostStatus::UNKNOWN);
});

it('needs a recorded balance for a prepaid account with no balance API, unless it is already in trouble', function () {
    $noBalance = CostEvaluator::evaluate('prepaid', new CheckResult(spendMtd: 12.0, spendPerDay: 1.0), costThresholds());
    expect($noBalance['status'])->toBe(CostStatus::SETUP)
        ->and($noBalance['reasons'])->toBe([CostEvaluator::REASON_BALANCE_UNKNOWN]);

    $exhausted = CostEvaluator::evaluate('prepaid', new CheckResult(spendMtd: 12.0, signals: ['exhausted' => CheckResult::LEVEL_CRITICAL]), costThresholds());
    expect($exhausted['status'])->toBe(CostStatus::CRITICAL);
});

it('computes burn from a balance series, skipping top-ups', function () {
    $day = 86400;
    $now = 10 * $day;
    $points = [
        [$now - 4 * $day, 100.0],
        [$now - 3 * $day, 90.0],
        [$now - 2 * $day, 80.0],
        // A top-up: the rise is not consumption.
        [$now - 1 * $day, 200.0],
        [$now, 190.0],
    ];

    expect(CostEvaluator::burnRate($points, $now, 7))->toBe(7.5);

    // Outside the window, or too short a span, says nothing.
    expect(CostEvaluator::burnRate([[$now - 30 * $day, 100.0], [$now, 50.0]], $now, 7))->toBeNull()
        ->and(CostEvaluator::burnRate([[$now - 3600, 100.0], [$now, 99.0]], $now, 7))->toBeNull()
        ->and(CostEvaluator::burnRate([[$now, 99.0]], $now, 7))->toBeNull();
});

it('projects month-end spend from the daily rate', function () {
    $now = CarbonImmutable::parse('2026-11-11 00:00:00', 'UTC');

    // Twenty days of November remain after midnight on the 11th.
    expect(CostEvaluator::monthEndForecast(100.0, 10.0, $now))->toBeGreaterThan(299.9)->toBeLessThan(300.1)
        ->and(CostEvaluator::monthEndForecast(100.0, null, $now))->toBe(100.0)
        ->and(CostEvaluator::monthEndForecast(null, 10.0, $now))->toBeNull()
        ->and(CostEvaluator::runwayDays(50.0, 0.0))->toBeNull()
        ->and(CostEvaluator::runwayDays(50.0, 20.0))->toBe(2.5);
});

it('ranks statuses for alerting and sorting', function () {
    expect(CostStatus::rank(CostStatus::CRITICAL))->toBeGreaterThan(CostStatus::rank(CostStatus::ERROR))
        ->and(CostStatus::rank(CostStatus::ERROR))->toBeGreaterThan(CostStatus::rank(CostStatus::LOW))
        ->and(CostStatus::rank(CostStatus::LOW))->toBeGreaterThan(CostStatus::rank(null))
        ->and(CostStatus::needsAttention(CostStatus::SETUP))->toBeFalse()
        ->and(CostStatus::sortOrder(CostStatus::CRITICAL))->toBeLessThan(CostStatus::sortOrder(CostStatus::LOW));
});

it('round-trips a result through a snapshot without inventing anything', function () {
    $result = new CheckResult(
        balance: 12.5,
        balanceUnit: 'USD',
        balanceEstimated: true,
        quotaUsed: 5.0,
        quotaLimit: 10.0,
        spendMtd: 3.0,
        signals: ['exhausted' => CheckResult::LEVEL_CRITICAL],
        details: ['tier' => 'TIER_2K'],
        exhaustedAt: CarbonImmutable::parse('2026-11-01T10:00:00Z'),
    );

    $back = CheckResult::fromSnapshot($result->toSnapshot());

    expect($back->balance)->toBe(12.5)
        ->and($back->balanceEstimated)->toBeTrue()
        ->and($back->signals)->toBe(['exhausted' => 'critical'])
        ->and($back->details)->toBe(['tier' => 'TIER_2K'])
        ->and($back->exhaustedAt?->toIso8601String())->toBe('2026-11-01T10:00:00+00:00');

    // An error code is a short identifier, never a provider's text.
    expect(CheckResult::error('Invalid API key sk-123')->errorCode)->toBe('check_failed');
});
