<?php

namespace App\Service;

use App\Service\Revenue\RevenueMetricContract;
use Illuminate\Support\Carbon;
use Laravel\Paddle\Cashier;
use UnexpectedValueException;

class PaddleCheckoutFunnel
{
    private const INCOMPLETE_STATUSES = ['draft', 'ready'];

    /**
     * @param null|callable(string, array): array $fetchPage
     */
    public function __construct(private $fetchPage = null)
    {
        $this->fetchPage ??= function (string $path, array $query): array {
            return Cashier::api('GET', $path, $query)->throw()->json();
        };
    }

    public function report(int $days = 60): array
    {
        $days = max(1, min($days, 180));
        $transactions = $this->fetchTransactions(Carbon::now('UTC')->subDays($days));
        $formyTransactions = array_values(array_filter($transactions, fn (array $transaction) => $this->isFormy($transaction)));

        $statusCounts = [];
        $originCounts = [];
        $stageCounts = [];
        $planCounts = [];
        $intervalCounts = [];
        $variantCounts = [];
        $sourceCounts = [];
        $gateCounts = [];
        $availablePaymentMethodCounts = [];
        $paymentMethodCounts = [];
        $paymentErrorCounts = [];
        $linkCounts = [];
        $failedTransactionCounts = [];
        $emailCounts = ['present' => 0, 'missing' => 0];
        $customerReferenceCounts = ['present' => 0, 'missing' => 0];

        foreach ($formyTransactions as $transaction) {
            $status = strtolower((string) ($transaction['status'] ?? 'unknown'));
            $origin = strtolower((string) ($transaction['origin'] ?? 'unknown'));
            $customData = is_array($transaction['custom_data'] ?? null) ? $transaction['custom_data'] : [];
            $payments = array_values(array_filter($transaction['payments'] ?? [], 'is_array'));
            $failedPayments = array_values(array_filter(
                $payments,
                fn (array $payment) =>
                in_array($payment['status'] ?? null, ['error', 'canceled', 'dropped'], true)
                || !empty($payment['error_code'])
            ));

            $this->increment($statusCounts, $status);
            $this->increment($originCounts, $origin);
            $this->increment($planCounts, $this->dimension($customData['plan_family'] ?? null, ['lite', 'basic', 'pro']));
            $this->increment($intervalCounts, $this->dimension($customData['plan'] ?? null, ['monthly', 'yearly']));
            $this->increment($variantCounts, $this->dimension($customData['checkout_variant'] ?? null, ['one-page', 'multi-page']));
            $this->increment($sourceCounts, $this->dimension($customData['source_surface'] ?? null, [
                'pricing_page', 'upgrade_modal', 'home_pricing', 'billing_settings', 'plan_limit', 'paddle_recovery_email', 'email',
                'discount_request',
            ]));
            $this->increment($gateCounts, $this->dimension($customData['gate'] ?? null, [
                'pricing_page_cta', 'subscription_modal', 'home_pricing_cta', 'billing_settings', 'plan_limit', 'paddle_recovery_email',
                'signer_blocked_email', 'quota_warning_email', 'quota_exhausted_email', 'trial_email', 'trial_midpoint_email', 'trial_last_day_email',
                'uploads_unavailable_email', 'storage_blocked_email', 'storage_warning_email', 'storage_exhausted_email',
                'discount_approved_email', 'discount_request_cta',
            ]));
            $this->increment($linkCounts, $this->checkoutLinkStatus($transaction));

            foreach ($transaction['available_payment_methods'] ?? [] as $availableMethod) {
                if (is_string($availableMethod) && $availableMethod !== '') {
                    $this->increment($availablePaymentMethodCounts, $availableMethod);
                }
            }

            $customer = is_array($transaction['customer'] ?? null) ? $transaction['customer'] : [];
            $hasEmail = is_string($customer['email'] ?? null) && trim($customer['email']) !== '';
            $emailCounts[$hasEmail ? 'present' : 'missing']++;
            $hasCustomerReference = is_string($transaction['customer_id'] ?? null)
                && trim($transaction['customer_id']) !== '';
            $customerReferenceCounts[$hasCustomerReference ? 'present' : 'missing']++;

            if (count($failedPayments) > 0) {
                $this->increment($failedTransactionCounts, $origin . '|' . $status);
            }

            if (in_array($status, self::INCOMPLETE_STATUSES, true)) {
                $stage = match (true) {
                    $status === 'draft' => 'draft',
                    count($failedPayments) > 0 => 'ready_after_failed_attempt',
                    count($payments) > 0 => 'ready_after_attempt',
                    default => 'ready_no_attempt',
                };
                $this->increment($stageCounts, $stage);
            }

            foreach ($payments as $payment) {
                $method = data_get($payment, 'method_details.type');
                if (is_string($method) && $method !== '') {
                    $this->increment($paymentMethodCounts, $method);
                }
                $errorCode = $payment['error_code'] ?? null;
                if (is_string($errorCode) && $errorCode !== '') {
                    $this->increment($paymentErrorCounts, $errorCode);
                }
            }
        }

        return [
            'contract_version' => 'paddle-transaction-status-v2',
            'generated_at' => Carbon::now('UTC')->toIso8601String(),
            'window_days' => $days,
            'population' => 'formy_custom_data_or_catalog_hint_not_verified_eligible_accounts',
            'source_transaction_records' => count($transactions),
            'other_app_or_unclassified_records' => count($transactions) - count($formyTransactions),
            'transaction_records' => count($formyTransactions),
            'completed_records' => $statusCounts['completed'] ?? 0,
            'paid_records' => $statusCounts['paid'] ?? 0,
            'billed_records' => $statusCounts['billed'] ?? 0,
            'draft_or_ready_records' => array_sum(array_intersect_key($statusCounts, array_flip(self::INCOMPLETE_STATUSES))),
            'checkout_conversion_rate' => RevenueMetricContract::unavailable('transaction_records_do_not_measure_checkout_sessions'),
            'captured_payment_accounts' => RevenueMetricContract::unavailable('trusted_owned_captures_not_reconciled'),
            'net_retained_revenue' => RevenueMetricContract::unavailable('captures_and_adjustments_not_reconciled'),
            'by_status' => $this->sorted($statusCounts),
            'by_origin' => $this->sorted($originCounts),
            'by_stage' => $this->sorted($stageCounts),
            'by_plan' => $this->sorted($planCounts),
            'by_interval' => $this->sorted($intervalCounts),
            'by_variant' => $this->sorted($variantCounts),
            'by_source' => $this->sorted($sourceCounts),
            'by_gate' => $this->sorted($gateCounts),
            'by_available_payment_method' => $this->sorted($availablePaymentMethodCounts),
            'by_payment_method' => $this->sorted($paymentMethodCounts),
            'by_payment_error' => $this->sorted($paymentErrorCounts),
            // origin|final status of each Formy transaction with at least one
            // failed attempt: tells a declined checkout that was retried and
            // paid apart from a renewal that never recovered.
            'failed_transactions_by_origin_status' => $this->sorted($failedTransactionCounts),
            // The Paddle account (and its webhook destination) is shared with
            // other products. Their failures are counted, never described, so
            // nobody reads the account-wide `transaction.payment_failed` volume
            // as Formy's again.
            'other_app_failed_payment_attempts' => $this->failedAttempts(array_filter(
                $transactions,
                fn (array $transaction) => !$this->isFormy($transaction),
            )),
            'checkout_links' => $this->sorted($linkCounts),
            'customer_email' => $emailCounts,
            'customer_reference' => $customerReferenceCounts,
            'notes' => [
                'These are transaction records across origins, including recurring transactions, not checkout sessions or eligible customer counts.',
                'Billed is an issued invoice; paid and completed are distinct statuses. Fully credited invoices can also be completed.',
                'Draft/ready records do not establish abandonment, and the status mix does not establish a checkout conversion rate.',
                'Known staff exclusions and trusted local ownership are not established by custom-data or catalog hints.',
                'API-origin transactions are not eligible for Paddle native checkout recovery.',
                'Web-origin transactions with app=formy are the post-migration recovery cohort.',
                'Custom-data dimensions use fixed allowlists; unexpected values are grouped as unknown, never echoed as identifiers.',
                'No customer IDs, user IDs, emails, or checkout URLs are included in this report.',
                'The Paddle account and webhook destination are shared with other products: account-wide payment_failed events are not Formy failures. Use by_payment_error and failed_transactions_by_origin_status.',
            ],
        ];
    }

    private function fetchTransactions(Carbon $since): array
    {
        $transactions = [];
        $seenPages = [];
        $path = 'transactions';
        $query = [
            'created_at[GTE]' => $since->format('Y-m-d\TH:i:s\Z'),
            'include' => 'customer,address,available_payment_methods',
            'per_page' => 30,
            'order_by' => 'created_at[ASC]',
        ];

        do {
            $body = ($this->fetchPage)($path, $query);
            $pagination = data_get($body, 'meta.pagination', []);
            if (!isset($body['data']) || !is_array($body['data']) || !array_is_list($body['data'])
                || !is_bool($pagination['has_more'] ?? null)) {
                throw new UnexpectedValueException('Paddle transaction response has incomplete data or pagination coverage.');
            }
            foreach ($body['data'] as $transaction) {
                if (!is_array($transaction) || !is_string($transaction['id'] ?? null) || $transaction['id'] === '') {
                    throw new UnexpectedValueException('Paddle transaction response contains an invalid entity.');
                }
                $transactions[$transaction['id']] = $transaction;
            }
            $next = $pagination['has_more'] ? ($pagination['next'] ?? null) : null;
            if ($pagination['has_more'] && (!is_string($next) || $next === '' || isset($seenPages[$next]))) {
                throw new UnexpectedValueException('Paddle pagination is missing or repeats its continuation link.');
            }
            if ($next) {
                $seenPages[$next] = true;
                $parts = parse_url($next);
                $path = ltrim($parts['path'] ?? '/transactions', '/');
                parse_str($parts['query'] ?? '', $query);
            }
        } while ($next);

        return array_values($transactions);
    }

    private function isFormy(array $transaction): bool
    {
        $customData = is_array($transaction['custom_data'] ?? null) ? $transaction['custom_data'] : [];
        $app = $customData['app'] ?? null;
        if (is_string($app) && trim($app) !== '') {
            return strtolower(trim($app)) === 'formy';
        }
        if (in_array($customData['plan_family'] ?? null, ['lite', 'basic', 'pro'], true)) {
            return true;
        }

        $formyPriceIds = array_values(BillingHelper::trialPriceIds());
        foreach (['lite', 'basic', 'pro'] as $family) {
            foreach (['monthly', 'yearly'] as $interval) {
                $priceId = BillingHelper::getPricing($family)[$interval] ?? null;
                if ($priceId) {
                    $formyPriceIds[] = $priceId;
                }
            }
        }

        foreach ($transaction['items'] ?? [] as $item) {
            if (in_array(data_get($item, 'price.id'), $formyPriceIds, true)) {
                return true;
            }
        }

        return false;
    }

    private function checkoutLinkStatus(array $transaction): string
    {
        $url = data_get($transaction, 'checkout.url');
        if (!is_string($url) || trim($url) === '') {
            return 'missing';
        }
        if (str_contains($url, '$checkoutSettingsData') || str_contains($url, '${')) {
            return 'placeholder';
        }
        $parts = parse_url($url);
        if (!in_array($parts['scheme'] ?? null, ['http', 'https'], true) || empty($parts['host'])) {
            return 'malformed';
        }
        parse_str($parts['query'] ?? '', $query);
        return ($query['_ptxn'] ?? null) === ($transaction['id'] ?? null) ? 'valid' : 'mismatched_transaction';
    }

    private function failedAttempts(array $transactions): int
    {
        $count = 0;
        foreach ($transactions as $transaction) {
            foreach ($transaction['payments'] ?? [] as $payment) {
                if (is_array($payment)
                    && (($payment['status'] ?? null) === 'error' || !empty($payment['error_code']))) {
                    $count++;
                }
            }
        }

        return $count;
    }

    private function increment(array &$counts, string $key): void
    {
        $counts[$key] = ($counts[$key] ?? 0) + 1;
    }

    private function dimension(mixed $value, array $allowed): string
    {
        return is_string($value) && in_array($value, $allowed, true) ? $value : 'unknown';
    }

    private function sorted(array $counts): array
    {
        arsort($counts);
        return $counts;
    }
}
