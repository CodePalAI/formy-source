<?php

namespace App\Service\Partners;

use App\Models\User;
use App\Service\Acquisition\SignupRefAttribution;
use App\Service\Revenue\RevenueMetricContract;
use App\Service\Revenue\RevenueMetricsReport;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;
use InvalidArgumentException;
use Laravel\Paddle\Cashier;

/**
 * The monthly partner statement: what each `partner_<code>` earned under the
 * published terms (/partners/terms, client/pages/partners/terms.vue).
 *
 * - **Who.** Accounts whose `users.signup_ref` is a canonical `partner_<code>`
 *   (SignupRefAttribution), and accounts without a partner `signup_ref` whose
 *   payments used a partner's member discount (PartnerDiscounts; a partner
 *   `signup_ref` always wins), in the revenue report's eligible population
 *   (blocked, staff and internal-domain accounts are counted per code as
 *   excluded and earn nothing). Attribution is the existing first-signup
 *   record or the discount Paddle reports; nothing here tracks anyone.
 * - **Payments.** Completed Paddle transactions Formy already stores
 *   (`transactions`, mirrored by Cashier), net of VAT: `total - tax`, in
 *   agorot. Only ILS is summed; another currency is counted, never converted.
 * - **Refunds.** Approved refunds, credits and chargebacks on those
 *   transactions, read from Paddle (PaddleAdjustments) because Formy does not
 *   store them, net of VAT, in the month Paddle approved them.
 * - **Commission.** 20% of payments billed within 24 months of the account's
 *   signup, less 20% of refunds of such payments, rounded to the agora per
 *   account per month.
 * - **Balance.** Every month from the first one with a partner payment is
 *   replayed: a balance of at least ₪200 is payable and resets to zero;
 *   anything less, including a negative balance after a refund, is carried
 *   into the next month. The replay assumes each payable balance was paid.
 *
 * Months are calendar months in Israel time. Per-account rows are for the
 * admin view and the CSV only.
 */
class PartnerStatement
{
    public const CONTRACT = 'partner-statement-v1';

    public const PREFIX = 'partner_';

    public const TIMEZONE = 'Asia/Jerusalem';

    public const CURRENCY = 'ILS';

    /** 20%, in basis points. */
    public const COMMISSION_BASIS_POINTS = 2000;

    public const COMMISSION_MONTHS = 24;

    /** ₪200 in agorot. A smaller balance rolls over to the next month. */
    public const PAYOUT_THRESHOLD_MINOR = 20000;

    public const CSV_COLUMNS = [
        'row_type', 'month', 'partner_code', 'account_id', 'signup_date', 'commission_until',
        'signups_in_month', 'signups_to_date', 'excluded_accounts',
        'paying_accounts_in_month', 'paying_accounts_to_date',
        'payments_in_month', 'payments_to_date', 'refunds_in_month', 'refunds_to_date',
        'commission_base_in_month', 'commission_in_month',
        'balance_brought_forward', 'balance_due', 'payable', 'carried_forward',
        'currency', 'refunds_status', 'credited_by',
    ];

    private const MONEY_FIELDS = [
        'payments_in_month', 'payments_to_date', 'refunds_in_month', 'refunds_to_date',
        'commission_base_in_month', 'commission_in_month', 'commission_to_date',
        'balance_brought_forward', 'balance_due', 'payable', 'carried_forward', 'assumed_paid_before',
    ];

    private const COUNT_FIELDS = [
        'signups_in_month', 'signups_to_date', 'excluded_accounts',
        'paying_accounts_in_month', 'paying_accounts_to_date',
    ];

    public function __construct(
        private RevenueMetricsReport $revenue,
        private PaddleAdjustments $adjustments,
    ) {
    }

    /**
     * The first instant of a `YYYY-MM` month, in Israel time.
     */
    public static function month(mixed $raw): CarbonImmutable
    {
        if (!is_string($raw) || preg_match('/^(\d{4})-(0[1-9]|1[0-2])$/D', $raw, $match) !== 1 || (int) $match[1] < 2000) {
            throw new InvalidArgumentException('A month is YYYY-MM, for example 2026-11.');
        }

        return CarbonImmutable::create((int) $match[1], (int) $match[2], 1, 0, 0, 0, self::TIMEZONE);
    }

    /**
     * The previous calendar month, the one a statement on the 1st covers.
     */
    public static function lastMonth(?CarbonInterface $now = null): string
    {
        return CarbonImmutable::instance($now ?? CarbonImmutable::now())->setTimezone(self::TIMEZONE)
            ->startOfMonth()->subMonthNoOverflow()->format('Y-m');
    }

    public function report(CarbonInterface $month): array
    {
        $from = CarbonImmutable::instance($month)->setTimezone(self::TIMEZONE)->startOfMonth();
        $to = $from->addMonthNoOverflow()->startOfMonth();
        $now = CarbonImmutable::now(self::TIMEZONE);
        if ($from->greaterThan($now)) {
            throw new InvalidArgumentException('That month has not started yet.');
        }
        $complete = $to->lessThanOrEqualTo($now);
        $cutoff = $complete ? $to : $now;
        $target = $from->format('Y-m');

        $signupCandidates = User::query()
            ->where('signup_ref', 'like', 'partner%')
            ->get(['id', 'email', 'signup_ref', 'created_at'])
            ->filter(fn (User $user) => str_starts_with((string) $user->signup_ref, self::PREFIX)
                && SignupRefAttribution::reported($user->signup_ref) === $user->signup_ref
                && $user->created_at !== null && $user->created_at->lessThan($cutoff))
            ->keyBy('id');
        $credits = $signupCandidates->map(fn (User $user) => ['code' => (string) $user->signup_ref, 'by' => 'signup_ref'])->all();
        $discountCandidates = $this->discountCredits($cutoff);
        $candidates = $signupCandidates;
        if ($discountCandidates !== []) {
            // A partner signup_ref always wins: the discount credits only
            // accounts no partner was credited with at signup.
            User::query()->whereKey(array_keys($discountCandidates))
                ->get(['id', 'email', 'signup_ref', 'created_at'])
                ->filter(fn (User $user) => !isset($credits[$user->id]) && !PartnerDiscounts::isPartnerRef($user->signup_ref)
                    && $user->created_at !== null && $user->created_at->lessThan($cutoff))
                ->each(function (User $user) use (&$credits, $candidates, $discountCandidates) {
                    $credits[$user->id] = ['code' => $discountCandidates[$user->id], 'by' => 'discount'];
                    $candidates->put($user->id, $user);
                });
        }
        $eligible = $candidates->isEmpty() ? [] : array_flip(array_map('intval', $this->revenue->eligibleUsers()
            ->whereKey($candidates->keys()->all())->pluck('users.id')->all()));

        $transactions = $this->transactions(array_keys($eligible), $cutoff);
        $coverage = ['transactions' => 0, 'invalid_amount_rows' => 0, 'other_currency_rows' => 0, 'refund_rows' => 0, 'invalid_refund_rows' => 0];
        $refundLookup = $this->adjustments->forTransactions(
            $transactions->flatten(1)->filter(fn ($transaction) => $transaction->currency === self::CURRENCY)->pluck('paddle_id')->all()
        );
        $refunds = collect($refundLookup['adjustments'])
            ->filter(fn (array $refund) => $refund['effective_at']->lessThan($cutoff))
            ->groupBy('transaction_id');

        $accounts = [];
        $monthly = [];
        foreach ($candidates as $user) {
            $id = (int) $user->id;
            if (!isset($eligible[$id])) {
                continue;
            }
            $signup = CarbonImmutable::instance($user->created_at)->setTimezone(self::TIMEZONE);
            $commissionUntil = $signup->addMonthsNoOverflow(self::COMMISSION_MONTHS);
            $account = [
                'account_id' => $id,
                'email' => (string) $user->email,
                'partner_code' => $credits[$id]['code'],
                'credited_by' => $credits[$id]['by'],
                'signup_at' => $signup->toIso8601String(),
                'commission_until' => $commissionUntil->toIso8601String(),
                'signed_up_in_month' => !$signup->lessThan($from),
                'paid_in_month' => false,
                'paid_to_date' => false,
            ] + array_fill_keys(['payments_in_month', 'payments_to_date', 'refunds_in_month', 'refunds_to_date', 'commission_base_in_month', 'commission_in_month', 'commission_to_date'], 0);
            $bases = [];

            foreach ($transactions->get($id, collect()) as $transaction) {
                $coverage['transactions']++;
                $billed = CarbonImmutable::instance($transaction->billed_at)->setTimezone(self::TIMEZONE);
                $total = RevenueMetricContract::amount($transaction->getRawOriginal('total'));
                $tax = RevenueMetricContract::amount($transaction->getRawOriginal('tax'));
                $inMonth = !$billed->lessThan($from);
                if ($total['sign'] === 1) {
                    $account['paid_to_date'] = true;
                    $account['paid_in_month'] = $account['paid_in_month'] || $inMonth;
                }
                if ($transaction->currency !== self::CURRENCY) {
                    $coverage['other_currency_rows']++;
                    continue;
                }
                $net = $total['minor_units'] !== null && $tax['minor_units'] !== null
                    ? RevenueMetricContract::subtract($total['minor_units'], $tax['minor_units']) : null;
                if ($net === null) {
                    $coverage['invalid_amount_rows']++;
                    continue;
                }
                $commissionable = !$billed->lessThan($signup) && $billed->lessThan($commissionUntil);
                $account['payments_to_date'] += $net;
                if ($inMonth) {
                    $account['payments_in_month'] += $net;
                }
                if ($commissionable) {
                    $bases[$billed->format('Y-m')] = ($bases[$billed->format('Y-m')] ?? 0) + $net;
                }

                foreach ($refunds->get($transaction->paddle_id, []) as $refund) {
                    $coverage['refund_rows']++;
                    if ($refund['net_minor'] === null || $refund['currency'] !== self::CURRENCY) {
                        $coverage['invalid_refund_rows']++;
                        continue;
                    }
                    $refundMonth = $refund['effective_at']->setTimezone(self::TIMEZONE)->format('Y-m');
                    $account['refunds_to_date'] += $refund['net_minor'];
                    if ($refundMonth === $target) {
                        $account['refunds_in_month'] += $refund['net_minor'];
                    }
                    if ($commissionable) {
                        $bases[$refundMonth] = ($bases[$refundMonth] ?? 0) - $refund['net_minor'];
                    }
                }
            }

            foreach ($bases as $key => $base) {
                if ($key > $target) {
                    continue;
                }
                $commission = self::commission($base);
                $monthly[$account['partner_code']][$key] = ($monthly[$account['partner_code']][$key] ?? 0) + $commission;
                $account['commission_to_date'] += $commission;
                if ($key === $target) {
                    $account['commission_base_in_month'] = $base;
                    $account['commission_in_month'] = $commission;
                }
            }
            $accounts[$account['partner_code']][] = $account;
        }

        $partners = [];
        foreach ($candidates->groupBy(fn (User $user) => $credits[$user->id]['code'])->sortKeys() as $code => $users) {
            $rows = $accounts[$code] ?? [];
            $partner = [
                'partner_code' => (string) $code,
                'signups_in_month' => count(array_filter($rows, fn ($row) => $row['signed_up_in_month'])),
                'signups_to_date' => count($rows),
                'excluded_accounts' => $users->count() - count($rows),
                'paying_accounts_in_month' => count(array_filter($rows, fn ($row) => $row['paid_in_month'])),
                'paying_accounts_to_date' => count(array_filter($rows, fn ($row) => $row['paid_to_date'])),
            ];
            foreach (['payments_in_month', 'payments_to_date', 'refunds_in_month', 'refunds_to_date', 'commission_base_in_month', 'commission_in_month', 'commission_to_date'] as $field) {
                $partner[$field] = array_sum(array_column($rows, $field));
            }
            $partner += $this->replay($monthly[$code] ?? [], $target);
            usort($rows, fn ($a, $b) => [$a['signup_at'], $a['account_id']] <=> [$b['signup_at'], $b['account_id']]);
            $partner['accounts'] = array_map(fn (array $row) => array_diff_key($row, ['partner_code' => true]), $rows);
            $partners[] = $partner;
        }

        $totals = [];
        foreach ([...self::COUNT_FIELDS, ...self::MONEY_FIELDS] as $field) {
            $totals[$field] = array_sum(array_column($partners, $field));
        }

        return [
            'contract' => self::CONTRACT,
            'month' => $target,
            'timezone' => self::TIMEZONE,
            'period_from' => $from->toIso8601String(),
            'period_to_exclusive' => $to->toIso8601String(),
            'observed_until' => $cutoff->toIso8601String(),
            'month_complete' => $complete,
            'generated_at' => $now->utc()->toIso8601String(),
            'currency' => self::CURRENCY,
            'unit' => 'minor',
            'terms' => [
                'commission_rate' => self::COMMISSION_BASIS_POINTS / 10000,
                'commission_months' => self::COMMISSION_MONTHS,
                'payout_threshold' => self::PAYOUT_THRESHOLD_MINOR,
            ],
            'refunds' => [
                'status' => $refundLookup['status'],
                'reason' => $refundLookup['reason'],
                'source' => 'paddle_adjustments_api',
            ],
            'coverage' => $coverage,
            'totals' => $totals,
            'partners' => $partners,
            'definitions' => [
                'signups' => 'eligible accounts credited to this partner code, created by the end of the month (in the month: created during it): users.signup_ref is the code, or the account has no partner signup_ref and a payment or subscription used the partner\'s member discount',
                'credited_by' => 'per account: signup_ref (the first-signup record) or discount (a payment or subscription used the partner\'s member discount; a partner signup_ref always wins)',
                'excluded_accounts' => 'accounts with this code outside the eligible population (blocked, staff or an internal domain); they earn nothing',
                'paying_accounts' => 'accounts with a completed Paddle transaction with a positive amount, billed in the month or by its end',
                'payments' => 'completed Paddle transactions stored by Formy, billed in the month or by its end, total minus tax (net of VAT), ILS agorot',
                'refunds' => 'approved Paddle refund, credit and chargeback adjustments on those transactions, net of tax, by the month Paddle approved them',
                'commission_base_in_month' => 'payments billed in the month within 24 months of the account\'s signup, less refunds approved in the month of such payments',
                'commission_in_month' => '20% of the base, rounded to the agora per account; the partner figure is the sum of its accounts',
                'balance_due' => 'balance brought forward plus the month\'s commission',
                'payable' => 'the balance due when it is at least ILS 200, otherwise 0',
                'carried_forward' => 'the balance due when it is below ILS 200 (it can be negative after a refund), otherwise 0',
                'assumed_paid_before' => 'payable balances of earlier months, which the replay assumes were paid',
            ],
            'limitations' => [
                'Attribution is the account\'s first signup (users.signup_ref; same-tab only, existing accounts are never reassigned), or, for an account without a partner signup_ref, a partner member discount on its payments; the 24 months still run from signup.',
                'Discount credit reads the discount id Formy stores from Paddle\'s transaction webhooks (from December 2026) and the subscription\'s current discount.',
                'Payments come from Formy\'s copy of completed Paddle transactions; billing time, not settlement.',
                'Refunds are read from Paddle when the statement is built; if Paddle cannot be read, commission is before refunds and refunds.status says so.',
                'The balance replays every month from the first partner payment and assumes each payable balance was paid; reconcile against the transfers actually made.',
                'Self-referrals and terminations are not detected; review them by hand.',
                'Payments in a currency other than ILS are counted in coverage and earn no commission here.',
            ],
        ];
    }

    /**
     * One CSV row per partner and per referred account, then a total row.
     * Money is in shekels with two decimals.
     *
     * @return list<list<string>>
     */
    public function csvRows(array $report): array
    {
        $rows = [self::CSV_COLUMNS];
        $status = (string) ($report['refunds']['status'] ?? '');
        foreach ($report['partners'] as $partner) {
            $rows[] = $this->csvRow('partner', $report['month'], $partner + ['refunds_status' => $status]);
            foreach ($partner['accounts'] as $account) {
                $rows[] = $this->csvRow('account', $report['month'], [
                    'partner_code' => $partner['partner_code'],
                    'signup_date' => substr($account['signup_at'], 0, 10),
                    'commission_until' => substr($account['commission_until'], 0, 10),
                    'refunds_status' => $status,
                ] + $account, partnerFields: false);
            }
        }
        $rows[] = $this->csvRow('total', $report['month'], $report['totals'] + ['refunds_status' => $status]);

        return $rows;
    }

    public function csv(array $report): string
    {
        $handle = fopen('php://temp', 'r+');
        foreach ($this->csvRows($report) as $row) {
            fputcsv($handle, $row, ',', '"', '');
        }
        rewind($handle);
        $csv = (string) stream_get_contents($handle);
        fclose($handle);

        return $csv;
    }

    public static function money(int $minor): string
    {
        $sign = $minor < 0 ? '-' : '';
        $minor = abs($minor);

        return $sign.intdiv($minor, 100).'.'.str_pad((string) ($minor % 100), 2, '0', STR_PAD_LEFT);
    }

    /**
     * 20% of an agorot amount, rounded half away from zero.
     */
    public static function commission(int $minor): int
    {
        $rounded = intdiv(abs($minor) * self::COMMISSION_BASIS_POINTS + 5000, 10000);

        return $minor < 0 ? -$rounded : $rounded;
    }

    /**
     * @param array<string, int> $commissions month key => commission
     * @return array{balance_brought_forward: int, balance_due: int, payable: int, carried_forward: int, assumed_paid_before: int}
     */
    private function replay(array $commissions, string $target): array
    {
        ksort($commissions);
        $carry = 0;
        $paidBefore = 0;
        foreach ($commissions as $key => $commission) {
            if ($key >= $target) {
                break;
            }
            $due = $carry + $commission;
            $payable = $due >= self::PAYOUT_THRESHOLD_MINOR ? $due : 0;
            $paidBefore += $payable;
            $carry = $due - $payable;
        }
        $due = $carry + ($commissions[$target] ?? 0);
        $payable = $due >= self::PAYOUT_THRESHOLD_MINOR ? $due : 0;

        return [
            'balance_brought_forward' => $carry,
            'balance_due' => $due,
            'payable' => $payable,
            'carried_forward' => $due - $payable,
            'assumed_paid_before' => $paidBefore,
        ];
    }

    /**
     * Accounts whose payments used a partner's member discount before the
     * cutoff, with the partner it credits: the earliest such completed
     * transaction decides, then a subscription carrying the discount (its
     * checkout may not have completed a payment yet, as on a trial).
     *
     * @return array<int, string> user id => partner code
     */
    private function discountCredits(CarbonImmutable $cutoff): array
    {
        $partners = PartnerDiscounts::partnersByDiscountId();
        if ($partners === []) {
            return [];
        }
        $morph = (new User())->getMorphClass();
        $credits = [];

        Cashier::$transactionModel::query()
            ->where('status', 'completed')
            ->where('billable_type', $morph)
            ->whereIn('paddle_discount_id', array_keys($partners))
            ->orderBy('billed_at')->orderBy('id')
            ->get(['billable_id', 'paddle_discount_id', 'billed_at'])
            ->filter(fn ($transaction) => $transaction->billed_at !== null && $transaction->billed_at->lessThan($cutoff))
            ->each(function ($transaction) use (&$credits, $partners) {
                $credits[(int) $transaction->billable_id] ??= $partners[$transaction->paddle_discount_id];
            });

        Cashier::$subscriptionModel::query()
            ->where('billable_type', $morph)
            ->whereIn('paddle_discount_id', array_keys($partners))
            ->orderBy('created_at')->orderBy('id')
            ->get(['billable_id', 'paddle_discount_id', 'created_at'])
            ->filter(fn ($subscription) => $subscription->created_at !== null && $subscription->created_at->lessThan($cutoff))
            ->each(function ($subscription) use (&$credits, $partners) {
                $credits[(int) $subscription->billable_id] ??= $partners[$subscription->paddle_discount_id];
            });

        return $credits;
    }

    /**
     * Completed transactions billed before the cutoff, by billable user id.
     *
     * @param list<int> $userIds
     * @return Collection<int, Collection<int, \Laravel\Paddle\Transaction>>
     */
    private function transactions(array $userIds, CarbonImmutable $cutoff): Collection
    {
        $rows = collect();
        foreach (array_chunk($userIds, 1000) as $chunk) {
            $rows = $rows->merge(Cashier::$transactionModel::query()
                ->where('status', 'completed')
                ->whereHasMorph('billable', [User::class], fn (Builder $users) => $users->whereKey($chunk))
                ->orderBy('billed_at')->orderBy('id')
                ->get());
        }

        return $rows
            ->filter(fn ($transaction) => $transaction->billed_at !== null && $transaction->billed_at->lessThan($cutoff))
            ->groupBy(fn ($transaction) => (int) $transaction->billable_id);
    }

    /**
     * @return list<string>
     */
    private function csvRow(string $type, string $month, array $values, bool $partnerFields = true): array
    {
        $row = [];
        foreach (self::CSV_COLUMNS as $column) {
            $value = match ($column) {
                'row_type' => $type,
                'month' => $month,
                'currency' => self::CURRENCY,
                default => $values[$column] ?? null,
            };
            if (!$partnerFields && (in_array($column, self::COUNT_FIELDS, true)
                || in_array($column, ['balance_brought_forward', 'balance_due', 'payable', 'carried_forward'], true))) {
                $value = null;
            }
            if ($value !== null && in_array($column, self::MONEY_FIELDS, true)) {
                $value = self::money((int) $value);
            }
            $row[] = $value === null ? '' : (string) $value;
        }

        return $row;
    }
}
