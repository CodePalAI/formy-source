<?php

namespace App\Service\Revenue;

use App\Models\Billing\Subscription;
use App\Models\User;
use App\Service\Admin\AdminSubscriptionService;
use App\Service\Billing\BillingSource;
use App\Service\Billing\SubscriptionState;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;
use Laravel\Paddle\Cashier;

class RevenueMetricsReport
{
    public function eligibleUsers(): Builder
    {
        return $this->constrainEligibleUsers(User::query());
    }

    public function constrainEligibleUsers(Builder $query): Builder
    {
        $query->whereNull('users.blocked_at');
        $this->excludeStaff($query);
        foreach (RevenueMetricContract::EXCLUDED_DOMAINS as $domain) {
            $query->whereRaw('LOWER(TRIM(users.email)) NOT LIKE ?', ['%@'.$domain]);
        }

        return $query;
    }

    /**
     * The window selects signups, not historical subscription state. Every
     * financial fact is a current local observation, without provider calls.
     */
    public function report(?CarbonInterface $from = null, ?CarbonInterface $to = null): array
    {
        $observedAt = Carbon::now('UTC');
        if (($from === null) !== ($to === null)
            || ($from !== null && (!$from->lessThan($to) || $to->greaterThan($observedAt)))) {
            throw new InvalidArgumentException('Supply both signup bounds with from < to <= observation time.');
        }

        $transactions = $this->transactions($observedAt);
        $subscriptions = $this->subscriptions($observedAt, $transactions['positive_account_ids']);
        $cohort = $this->eligibleUsers();
        if ($from !== null) {
            $cohort->where('users.created_at', '>=', $this->databaseTime($from))
                ->where('users.created_at', '<', $this->databaseTime($to));
        } else {
            $cohort->where('users.created_at', '<=', $this->databaseTime($observedAt));
        }

        $cohortReport = [
            'signup_from' => $from === null ? null : Carbon::instance($from)->utc()->toIso8601String(),
            'signup_to_exclusive' => $to === null ? null : Carbon::instance($to)->utc()->toIso8601String(),
            'accounts' => (clone $cohort)->count(),
            'historical_positive_completed_transaction_accounts_as_of' => (clone $cohort)
                ->whereKey($transactions['positive_account_ids'])->count(),
        ];
        foreach ([7, 30] as $days) {
            $cohortReport['d'.$days] = [
                'mature_accounts' => (clone $cohort)
                    ->where('users.created_at', '<=', $this->databaseTime($observedAt->copy()->subDays($days)))
                    ->count(),
                'captured_payment_accounts' => RevenueMetricContract::unavailable('capture_time_not_recorded'),
                'retained_paying_rate' => RevenueMetricContract::unavailable('captures_and_adjustments_not_reconciled'),
            ];
        }

        unset($transactions['positive_account_ids']);

        return [
            'contract_version' => RevenueMetricContract::VERSION,
            'observed_at' => $observedAt->toIso8601String(),
            'source' => 'local_cashier_records',
            'consistency' => 'best_effort_current_local_reads',
            'exclusion_policy' => RevenueMetricContract::EXCLUSION_POLICY,
            'population' => $this->population(),
            'transactions' => $transactions,
            'subscription_entitlements' => $subscriptions,
            'signup_cohort' => $cohortReport,
            'financial_outcomes' => RevenueMetricContract::unavailableOutcomes(),
            'limitations' => [
                'Positive original completed records can include fully credited invoices without captured cash.',
                'Original amounts include tax and precede credits and adjustments; negative amounts are not classified as refunds.',
                'Currency totals are integer minor units, never converted or combined across currencies.',
                'Subscription states and cohort as-of outcomes are current observations, not historical access or fixed-horizon payments.',
                'Billable ownership is local; missing provider records, unknown internal users and hard-deleted owners remain coverage gaps.',
                'Separate local reads are not an atomic ledger snapshot; concurrent writes can change partitions during collection.',
                'This report does not establish bank settlement, retained revenue, catalog MRR or SEO uplift.',
            ],
        ];
    }

    private function staffEmails(): array
    {
        $emails = [];
        foreach (['admin_emails', 'moderator_emails', 'template_editor_emails'] as $key) {
            foreach ((array) config('opnform.'.$key, []) as $email) {
                if (is_string($email) && trim($email) !== '') {
                    $emails[] = strtolower(trim($email));
                }
            }
        }

        return array_values(array_unique($emails));
    }

    private function excludeStaff(Builder $query): Builder
    {
        $emails = $this->staffEmails();
        if ($emails !== []) {
            $query->whereNotIn(DB::raw('LOWER(TRIM(users.email))'), $emails);
        }

        return $query;
    }

    private function population(): array
    {
        $total = User::query()->count();
        $blocked = User::query()->whereNotNull('blocked_at')->count();
        $unblocked = User::query()->whereNull('blocked_at')->count();
        $nonStaff = $this->excludeStaff(User::query()->whereNull('blocked_at'))->count();
        $eligible = $this->eligibleUsers()->count();

        return [
            'accounts' => $total,
            'eligible_accounts' => $eligible,
            'excluded_accounts' => $total - $eligible,
            'excluded_by_first_reason' => [
                'blocked' => $blocked,
                'configured_staff' => $unblocked - $nonStaff,
                'internal_or_example_domain' => $nonStaff - $eligible,
            ],
        ];
    }

    private function ownershipCounts(Builder $query): array
    {
        $total = (clone $query)->count();
        $owned = (clone $query)->whereHasMorph('billable', [User::class])->count();
        $eligible = (clone $query)->whereHasMorph('billable', [User::class], $this->constrainEligibleUsers(...))->count();

        return [
            'source_rows' => $total,
            'eligible_owner_rows' => $eligible,
            'excluded_owner_rows' => $owned - $eligible,
            'unmatched_or_non_user_rows' => $total - $owned,
        ];
    }

    private function transactions(Carbon $observedAt): array
    {
        $query = Cashier::$transactionModel::query();
        $result = [
            ...$this->ownershipCounts($query),
            'observed_completed_rows' => 0,
            'other_status_rows' => 0,
            'future_or_missing_time_rows' => 0,
            'amount_shapes' => [],
            'amount_signs' => ['positive' => 0, 'zero' => 0, 'negative' => 0, 'unknown' => 0],
            'invalid_currency_rows' => 0,
            'original_amounts_by_currency' => [],
        ];
        $accounts = [];
        $currencies = [];
        $query->whereHasMorph('billable', [User::class], $this->constrainEligibleUsers(...));
        foreach ($query->cursor() as $transaction) {
            if ($transaction->status !== 'completed') {
                $result['other_status_rows']++;
                continue;
            }
            if ($transaction->billed_at === null || $transaction->created_at === null
                || $transaction->billed_at->greaterThan($observedAt)
                || $transaction->created_at->greaterThan($observedAt)) {
                $result['future_or_missing_time_rows']++;
                continue;
            }

            $result['observed_completed_rows']++;
            $amount = RevenueMetricContract::amount($transaction->getRawOriginal('total'));
            $tax = RevenueMetricContract::amount($transaction->getRawOriginal('tax'));
            $result['amount_shapes'][$amount['shape']] = ($result['amount_shapes'][$amount['shape']] ?? 0) + 1;
            $sign = match ($amount['sign']) {
                1 => 'positive', 0 => 'zero', -1 => 'negative', default => 'unknown'
            };
            $result['amount_signs'][$sign]++;
            if ($amount['sign'] === 1) {
                $accounts[$transaction->billable_id] = true;
            }

            $currency = RevenueMetricContract::currency($transaction->currency);
            if ($currency === null) {
                $result['invalid_currency_rows']++;
                continue;
            }
            $row = $currencies[$currency] ?? [
                'currency' => $currency, 'unit' => 'minor',
                'records' => 0, 'total_including_tax' => 0, 'tax' => 0,
                'invalid_amount_rows' => 0,
            ];
            $row['records']++;
            if ($amount['minor_units'] === null || $tax['minor_units'] === null) {
                $row['invalid_amount_rows']++;
                $row['total_including_tax'] = $row['tax'] = null;
            } else {
                $row['total_including_tax'] = RevenueMetricContract::add($row['total_including_tax'], $amount['minor_units']);
                $row['tax'] = RevenueMetricContract::add($row['tax'], $tax['minor_units']);
            }
            $currencies[$currency] = $row;
        }

        ksort($currencies);
        ksort($result['amount_shapes']);
        foreach ($currencies as $row) {
            $valid = $row['total_including_tax'] !== null && $row['tax'] !== null;
            $beforeTax = $valid ? RevenueMetricContract::subtract($row['total_including_tax'], $row['tax']) : null;
            $valid = $valid && $beforeTax !== null;
            $row['status'] = $valid ? 'original_records_only' : 'unavailable';
            $row['reason'] = $valid ? null : ($row['invalid_amount_rows'] > 0 ? 'invalid_minor_unit_values' : 'integer_sum_overflow');
            $row['total_including_tax'] = $valid ? (string) $row['total_including_tax'] : null;
            $row['tax'] = $valid ? (string) $row['tax'] : null;
            $row['total_excluding_tax'] = $valid ? (string) $beforeTax : null;
            $result['original_amounts_by_currency'][] = $row;
        }
        $result['historical_positive_completed_transaction_accounts'] = count($accounts);
        $result['positive_account_ids'] = array_keys($accounts);

        return $result;
    }

    private function subscriptions(Carbon $observedAt, array $positiveAccounts): array
    {
        $query = Subscription::query();
        $result = [
            ...$this->ownershipCounts($query),
            'basis' => 'current_local_subscription_status_not_payment',
            'by_source_and_status' => [],
            'by_derived_state' => [],
            'stale_live_rows' => 0,
            'active_paddle_accounts_with_historical_positive_record' => 0,
        ];
        $groups = [];
        $activePaddle = [];
        // A signature-form trial is a manual row too; it gets its own bucket.
        $appTrials = array_flip(Subscription::query()->whereRaw(BillingSource::appTrialSql())->pluck('id')->all());
        $query->whereHasMorph('billable', [User::class], $this->constrainEligibleUsers(...));
        foreach ($query->cursor() as $subscription) {
            $source = match (true) {
                isset($appTrials[$subscription->id]) => 'app_trial',
                str_starts_with($subscription->paddle_id, AdminSubscriptionService::MANUAL_PREFIX) => 'manual_grant',
                preg_match('/^sub_[a-z0-9]{26}$/D', $subscription->paddle_id) === 1 => 'paddle',
                default => 'unknown',
            };
            $status = in_array($subscription->status, ['active', 'trialing', 'past_due', 'paused', 'canceled'], true)
                ? $subscription->status : 'unknown';
            $key = $source.':'.$status;
            $groups[$key] ??= ['source' => $source, 'status' => $status, 'rows' => 0, 'accounts' => []];
            $groups[$key]['rows']++;
            $groups[$key]['accounts'][$subscription->billable_id] = true;
            if ($source === 'paddle' && $status === 'active') {
                $activePaddle[$subscription->billable_id] = true;
            }
            $state = SubscriptionState::for($subscription, $observedAt);
            $state = in_array($state, SubscriptionState::all(), true) ? $state : 'unknown';
            $result['by_derived_state'][$state] = ($result['by_derived_state'][$state] ?? 0) + 1;
            $result['stale_live_rows'] += (int) SubscriptionState::isStale($subscription, $observedAt);
        }
        ksort($groups);
        ksort($result['by_derived_state']);
        foreach ($groups as $group) {
            $group['accounts'] = count($group['accounts']);
            $result['by_source_and_status'][] = $group;
        }
        $result['active_paddle_accounts'] = count($activePaddle);
        $result['active_paddle_accounts_with_historical_positive_record'] = count(array_intersect(array_keys($activePaddle), $positiveAccounts));
        $result['active_paddle_accounts_without_historical_positive_record'] = count($activePaddle) - $result['active_paddle_accounts_with_historical_positive_record'];
        $result['active_license_accounts'] = $this->eligibleUsers()->whereHas('licenses', fn ($licenses) => $licenses->active())->count();
        $grants = array_values(array_filter(array_map(
            fn ($email) => is_string($email) ? strtolower(trim($email)) : '',
            (array) config('opnform.extra_pro_users_emails', []),
        )));
        $result['configured_access_grant_accounts'] = $this->eligibleUsers()
            ->whereIn(DB::raw('LOWER(TRIM(users.email))'), $grants)->count();
        $result['account_groups_overlap'] = true;

        return $result;
    }

    /**
     * When each account first had a completed transaction with a positive
     * original amount, by the same row rules as
     * `historical_positive_completed_transaction_accounts`: local Cashier
     * records only, `billed_at` and `created_at` at or before the observation.
     *
     * `billed_at` is billing time, not payment capture or settlement.
     *
     * @param array<int, int> $userIds
     * @return array<int, Carbon> user id => earliest qualifying billed_at
     */
    public function firstPositiveCompletedTransactions(array $userIds, CarbonInterface $observedAt): array
    {
        $observed = Carbon::instance($observedAt)->utc();
        $first = [];
        foreach (array_chunk(array_values($userIds), 1000) as $chunk) {
            $query = Cashier::$transactionModel::query()
                ->where('status', 'completed')
                ->whereHasMorph('billable', [User::class], fn (Builder $users) => $users->whereKey($chunk));
            foreach ($query->cursor() as $transaction) {
                if ($transaction->billed_at === null || $transaction->created_at === null
                    || $transaction->billed_at->greaterThan($observed)
                    || $transaction->created_at->greaterThan($observed)
                    || RevenueMetricContract::amount($transaction->getRawOriginal('total'))['sign'] !== 1) {
                    continue;
                }
                $id = (int) $transaction->billable_id;
                $billed = Carbon::instance($transaction->billed_at)->utc();
                if (!isset($first[$id]) || $billed->lessThan($first[$id])) {
                    $first[$id] = $billed;
                }
            }
        }

        return $first;
    }

    private function databaseTime(CarbonInterface $time): Carbon
    {
        return Carbon::instance($time)->setTimezone((string) config('app.timezone', 'UTC'));
    }
}
