<?php

namespace App\Service\Costs;

use App\Models\AdminAlert;
use App\Models\Costs\ApiCostProvider;
use App\Service\Admin\AdminAlertService;
use App\Service\Costs\Providers\CostProvider;

/**
 * Tells the owner when a vendor needs topping up, through the admin alerts
 * every other operator signal uses (AdminAlertService: the /admin/alerts
 * queue, the ADMIN_EMAILS mail, the Slack line).
 *
 * Once per change, never per check. `api_cost_providers.alert_status` holds
 * the worst level the owner has been told about since the vendor was last
 * fine, and an alert goes out only when:
 *
 * - a vendor enters low, critical or error (an error only after
 *   `error_alert_after` failed checks in a row, so a dropped connection is
 *   not news);
 * - it gets worse than anything already announced;
 * - it is still critical a day (`critical_reminder_hours`) after the last
 *   alert;
 * - it is fine again after an alert: a "recovered" note.
 *
 * "Needs setup" and "unknown" change nothing when the check could not run:
 * they describe what we cannot see, not the account. A check that ran and
 * found no trouble counts as fine.
 */
class CostAlerts
{
    public function __construct(private AdminAlertService $alerts)
    {
    }

    /**
     * @param  array{status: string, reasons: list<string>, runway_days: ?float, burn_per_day: ?float, quota_percent: ?float}  $evaluation
     */
    public function process(CostProvider $provider, ApiCostProvider $state, array $evaluation, CheckResult $result): ?string
    {
        $status = $evaluation['status'];
        $previous = $state->alert_status;
        $now = now();

        // A check that ran and found nothing wrong, even with no balance to
        // judge (OpenAI before one is recorded), means the trouble is over.
        if ($result->succeeded() && in_array($status, [CostStatus::SETUP, CostStatus::UNKNOWN], true)) {
            $status = CostStatus::OK;
        }

        if (! in_array($status, [CostStatus::OK, CostStatus::LOW, CostStatus::CRITICAL, CostStatus::ERROR], true)) {
            return null;
        }

        if ($status === CostStatus::ERROR && $state->consecutive_errors < max(1, (int) config('costs.error_alert_after', 2))) {
            return null;
        }

        if ($status === CostStatus::OK) {
            if ($previous === null) {
                return null;
            }
            $this->send($provider, 'recovered', $status, $previous, $evaluation, $result);
            $state->forceFill(['alert_status' => null, 'alert_sent_at' => $now])->save();

            return 'recovered';
        }

        $kind = null;
        if (CostStatus::rank($status) > CostStatus::rank($previous)) {
            $kind = $previous === null ? 'entered' : 'worsened';
        } elseif ($status === CostStatus::CRITICAL
            && $previous === CostStatus::CRITICAL
            && ($state->alert_sent_at === null
                || $state->alert_sent_at->lessThanOrEqualTo($now->copy()->subHours(max(1, (int) config('costs.critical_reminder_hours', 24)))))) {
            $kind = 'reminder';
        }

        if ($kind === null) {
            return null;
        }

        $this->send($provider, $kind, $status, $previous, $evaluation, $result);
        $state->forceFill([
            'alert_status' => CostStatus::rank($status) >= CostStatus::rank($previous) ? $status : $previous,
            'alert_sent_at' => $now,
        ])->save();

        return $kind;
    }

    /**
     * @param  array<string, mixed>  $evaluation
     */
    private function send(CostProvider $provider, string $kind, string $status, ?string $previous, array $evaluation, CheckResult $result): void
    {
        $name = $provider->name();
        $topUp = $provider->links()['top_up'] ?? null;
        $costsUrl = front_url('/admin/costs');
        $facts = self::facts($evaluation, $result);

        $title = match ($kind) {
            'recovered' => "{$name}: back to normal",
            'reminder' => "{$name}: still needs a top-up",
            default => match ($status) {
                CostStatus::CRITICAL => "{$name}: top up now",
                CostStatus::LOW => "{$name}: running low",
                default => "{$name}: the cost check is failing",
            },
        };
        if ($facts !== [] && $kind !== 'recovered') {
            $title .= ' ('.implode(', ', array_slice($facts, 0, 2)).')';
        }

        $reason = match (true) {
            $kind === 'recovered' => "{$name} is fine again after a {$previous} alert.",
            $status === CostStatus::ERROR => "The {$name} check failed ".($result->errorCode ? "({$result->errorCode}) " : '').'several times in a row, so /admin/costs cannot see its balance or quota. Check the key on the provider\'s side.',
            default => ucfirst(implode('; ', $facts ?: ['see /admin/costs'])).($evaluation['reasons'] ? '. Why: '.implode(', ', $evaluation['reasons']).'.' : '.'),
        };

        $severity = match (true) {
            $kind === 'recovered' => AdminAlert::SEVERITY_INFO,
            $status === CostStatus::CRITICAL => AdminAlert::SEVERITY_CRITICAL,
            default => AdminAlert::SEVERITY_WARNING,
        };

        $meta = array_filter([
            'provider' => $provider->id(),
            'status' => $status,
            'previous_status' => $previous,
            'alert' => $kind,
            'balance' => $result->balance !== null ? round($result->balance, 2).' '.$result->balanceUnit.($result->balanceEstimated ? ' (estimated)' : '') : null,
            'runway_days' => $evaluation['runway_days'],
            'quota_used_percent' => $evaluation['quota_percent'],
            'spend_month_to_date' => $result->spendMtd !== null ? round($result->spendMtd, 2).' '.($result->spendCurrency ?? 'USD') : null,
            'error_code' => $result->errorCode,
            'top_up_url' => $kind === 'recovered' ? null : $topUp,
            'costs_url' => $costsUrl,
            'action_url' => $kind === 'recovered' ? $costsUrl : ($topUp ?? $costsUrl),
            'action_label' => $kind === 'recovered' || $topUp === null ? 'Open /admin/costs' : "Top up {$name}",
        ], fn ($value) => $value !== null && $value !== '');

        $this->alerts->raise(
            type: AdminAlert::TYPE_COSTS_PROVIDER,
            title: $title,
            reason: $reason,
            severity: $severity,
            target: ApiCostProvider::for($provider->id()),
            meta: $meta,
            fold: false,
        );
    }

    /**
     * The numbers worth a subject line.
     *
     * @param  array<string, mixed>  $evaluation
     * @return list<string>
     */
    public static function facts(array $evaluation, CheckResult $result): array
    {
        $facts = [];
        if ($result->balance !== null) {
            $facts[] = 'balance '.self::amount($result->balance, $result->balanceUnit).($result->balanceEstimated ? ' (est.)' : '');
        }
        if ($evaluation['runway_days'] !== null) {
            $facts[] = '~'.$evaluation['runway_days'].' days left';
        }
        if ($evaluation['quota_percent'] !== null) {
            $facts[] = $evaluation['quota_percent'].'% of the '.($result->quotaPeriod ?? '').' quota used';
        }
        $overBudget = array_intersect([CostEvaluator::REASON_BUDGET_EXCEEDED, CostEvaluator::REASON_FORECAST_OVER_BUDGET], $evaluation['reasons'] ?? []);
        if ($result->spendMtd !== null && $overBudget !== []) {
            $facts[] = 'month to date '.self::amount($result->spendMtd, $result->spendCurrency ?? 'USD')
                .($result->spendForecast !== null ? ', forecast '.self::amount($result->spendForecast, $result->spendCurrency ?? 'USD') : '');
        }

        return $facts;
    }

    private static function amount(float $value, ?string $unit): string
    {
        return match ($unit) {
            'USD', null => '$'.number_format($value, 2),
            'sms' => number_format($value, 0).' SMS',
            default => number_format($value, 2).' '.$unit,
        };
    }
}
