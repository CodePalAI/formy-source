<?php

namespace App\Service\Costs;

use Carbon\CarbonInterface;

/**
 * Judges one check: OK, low, critical, error, needs setup or unknown, and why.
 *
 * Pure: no clock, no database, no config. Everything it needs is passed in,
 * so the page (which re-judges stored checks under the thresholds an admin
 * just saved), the alerts and the tests all get the same answer.
 *
 * The rules (thresholds are per provider, config/costs.php and the page):
 *
 * - prepaid balance: critical at or below zero, under `critical_balance`, or
 *   with fewer than `runway_critical_days` left at the current burn; low under
 *   `low_balance` or with fewer than `runway_low_days` left.
 * - quota: low from `quota_low_percent` used, critical from
 *   `quota_critical_percent`.
 * - postpaid budget: low when the month-end forecast passes `monthly_budget`,
 *   critical once month-to-date spend already has.
 * - signals an adapter raised (a suspended account, a refused payment) count
 *   at the level the adapter gave them.
 * - a prepaid account with no balance to read (OpenAI before an admin records
 *   one) needs setup, unless a signal already says it is in trouble.
 */
final class CostEvaluator
{
    public const REASON_EXHAUSTED = 'exhausted';
    public const REASON_BALANCE_CRITICAL = 'balance_below_critical';
    public const REASON_BALANCE_LOW = 'balance_below_low';
    public const REASON_RUNWAY_CRITICAL = 'runway_critical';
    public const REASON_RUNWAY_LOW = 'runway_low';
    public const REASON_QUOTA_CRITICAL = 'quota_critical';
    public const REASON_QUOTA_LOW = 'quota_low';
    public const REASON_BUDGET_EXCEEDED = 'budget_exceeded';
    public const REASON_FORECAST_OVER_BUDGET = 'forecast_over_budget';
    public const REASON_BALANCE_UNKNOWN = 'balance_unknown';

    /**
     * @param  array<string, float|int|null>  $thresholds
     * @return array{status: string, reasons: list<string>, runway_days: ?float, burn_per_day: ?float, quota_percent: ?float}
     */
    public static function evaluate(string $billing, CheckResult $result, array $thresholds, ?float $burnPerDay = null): array
    {
        $burn = $result->spendPerDay ?? $burnPerDay;
        if ($burn !== null && $burn < 0) {
            $burn = null;
        }

        $quotaPercent = self::quotaPercent($result->quotaUsed, $result->quotaLimit);
        $runway = self::runwayDays($result->balance, $burn);

        $base = [
            'runway_days' => $runway,
            'burn_per_day' => $burn,
            'quota_percent' => $quotaPercent,
        ];

        if ($result->outcome === CheckResult::OUTCOME_SETUP) {
            return ['status' => CostStatus::SETUP, 'reasons' => []] + $base;
        }
        if ($result->outcome !== CheckResult::OUTCOME_OK) {
            return ['status' => CostStatus::ERROR, 'reasons' => []] + $base;
        }

        $critical = [];
        $low = [];

        foreach ($result->signals as $code => $level) {
            if ($level === CheckResult::LEVEL_CRITICAL) {
                $critical[] = $code;
            } elseif ($level === CheckResult::LEVEL_LOW) {
                $low[] = $code;
            }
        }

        if ($result->balance !== null) {
            $criticalFloor = self::number($thresholds['critical_balance'] ?? null);
            $lowFloor = self::number($thresholds['low_balance'] ?? null);

            if ($result->balance <= 0) {
                $critical[] = self::REASON_EXHAUSTED;
            } elseif ($criticalFloor !== null && $result->balance < $criticalFloor) {
                $critical[] = self::REASON_BALANCE_CRITICAL;
            } elseif ($lowFloor !== null && $result->balance < $lowFloor) {
                $low[] = self::REASON_BALANCE_LOW;
            }

            if ($runway !== null && $result->balance > 0) {
                $runwayCritical = self::number($thresholds['runway_critical_days'] ?? null);
                $runwayLow = self::number($thresholds['runway_low_days'] ?? null);
                if ($runwayCritical !== null && $runway < $runwayCritical) {
                    $critical[] = self::REASON_RUNWAY_CRITICAL;
                } elseif ($runwayLow !== null && $runway < $runwayLow) {
                    $low[] = self::REASON_RUNWAY_LOW;
                }
            }
        }

        if ($quotaPercent !== null) {
            $quotaCritical = self::number($thresholds['quota_critical_percent'] ?? null);
            $quotaLow = self::number($thresholds['quota_low_percent'] ?? null);
            if ($quotaCritical !== null && $quotaPercent >= $quotaCritical) {
                $critical[] = self::REASON_QUOTA_CRITICAL;
            } elseif ($quotaLow !== null && $quotaPercent >= $quotaLow) {
                $low[] = self::REASON_QUOTA_LOW;
            }
        }

        $budget = self::number($thresholds['monthly_budget'] ?? null);
        if ($budget !== null && $budget > 0) {
            if ($result->spendMtd !== null && $result->spendMtd > $budget) {
                $critical[] = self::REASON_BUDGET_EXCEEDED;
            } elseif ($result->spendForecast !== null && $result->spendForecast > $budget) {
                $low[] = self::REASON_FORECAST_OVER_BUDGET;
            }
        }

        if ($critical !== []) {
            return ['status' => CostStatus::CRITICAL, 'reasons' => array_values(array_unique([...$critical, ...$low]))] + $base;
        }
        if ($low !== []) {
            return ['status' => CostStatus::LOW, 'reasons' => array_values(array_unique($low))] + $base;
        }
        // A prepaid account whose balance nobody can read: nothing to judge
        // until an admin records one, however fine the spend looks.
        if ($billing === 'prepaid' && $result->balance === null) {
            return ['status' => CostStatus::SETUP, 'reasons' => [self::REASON_BALANCE_UNKNOWN]] + $base;
        }
        if (! $result->hasMeasurements()) {
            return ['status' => CostStatus::UNKNOWN, 'reasons' => []] + $base;
        }

        return ['status' => CostStatus::OK, 'reasons' => []] + $base;
    }

    /**
     * Average daily consumption from a balance series, over its last
     * `$windowDays`. A rise between two readings is a top-up and is skipped
     * rather than counted against the burn; a series shorter than six hours
     * says nothing yet and gives null.
     *
     * @param  list<array{0: int, 1: float}>  $points  [unix seconds, balance]
     */
    public static function burnRate(array $points, int $nowTimestamp, int $windowDays = 7): ?float
    {
        $since = $nowTimestamp - $windowDays * 86400;
        $points = array_values(array_filter($points, fn ($point) => $point[0] >= $since && $point[0] <= $nowTimestamp));
        usort($points, fn ($a, $b) => $a[0] <=> $b[0]);

        if (count($points) < 2) {
            return null;
        }

        $elapsedDays = ($points[array_key_last($points)][0] - $points[0][0]) / 86400;
        if ($elapsedDays < 0.25) {
            return null;
        }

        $consumed = 0.0;
        for ($i = 1, $n = count($points); $i < $n; $i++) {
            $drop = $points[$i - 1][1] - $points[$i][1];
            if ($drop > 0) {
                $consumed += $drop;
            }
        }

        return round($consumed / $elapsedDays, 4);
    }

    public static function runwayDays(?float $balance, ?float $burnPerDay): ?float
    {
        if ($balance === null || $burnPerDay === null || $burnPerDay <= 0) {
            return null;
        }

        return round(max(0, $balance) / $burnPerDay, 1);
    }

    /** Month-to-date plus the daily rate for each day still to come, today's rest included. */
    public static function monthEndForecast(?float $spendMtd, ?float $perDay, CarbonInterface $now): ?float
    {
        if ($spendMtd === null) {
            return null;
        }
        if ($perDay === null || $perDay <= 0) {
            return round($spendMtd, 4);
        }

        $endOfMonth = $now->copy()->endOfMonth();
        $daysLeft = max(0, ($endOfMonth->getTimestamp() - $now->getTimestamp()) / 86400);

        return round($spendMtd + $perDay * $daysLeft, 4);
    }

    public static function quotaPercent(?float $used, ?float $limit): ?float
    {
        if ($used === null || $limit === null || $limit <= 0) {
            return null;
        }

        return round($used / $limit * 100, 1);
    }

    private static function number(mixed $value): ?float
    {
        return is_numeric($value) ? (float) $value : null;
    }
}
