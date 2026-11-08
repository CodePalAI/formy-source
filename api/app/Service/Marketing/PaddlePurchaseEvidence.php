<?php

namespace App\Service\Marketing;

use App\Models\User;
use App\Service\Revenue\RevenueMetricContract;
use DateTimeImmutable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;
use Laravel\Paddle\Cashier;

class PaddlePurchaseEvidence
{
    public const VERSION = 'paddle-webhook-gross-capture-v1';

    public function classify(User $user, object $transaction, array $payload): array
    {
        $data = $payload['data'] ?? null;
        if (!is_array($data) || !$transaction instanceof Model || !$transaction->exists
            || !is_a($transaction, Cashier::$transactionModel)) {
            return $this->unavailable('transaction_not_persisted');
        }
        $id = $data['id'] ?? null;
        if (!is_string($id) || !preg_match('/^txn_[a-z0-9]{26}$/D', $id) || $transaction->paddle_id !== $id) {
            return $this->unavailable('transaction_identity_mismatch');
        }
        $record = Cashier::$transactionModel::query()->whereKey($transaction->getKey())->where('paddle_id', $id)->first();
        if (!$record || !$user->exists
            || $record->billable_type !== $user->getMorphClass()
            || (string) $record->billable_id !== (string) $user->getKey()) {
            return $this->unavailable('billable_mismatch');
        }
        if (!is_string($data['customer_id'] ?? null)
            || !$user->customer()->where('paddle_id', $data['customer_id'])->exists()) {
            return $this->unavailable('customer_mismatch');
        }
        $currency = RevenueMetricContract::currency($data['currency_code'] ?? null);
        if ($currency === null || $record->currency !== $currency) {
            return $this->unavailable('currency_mismatch');
        }
        if ($record->status !== 'completed' || ($data['status'] ?? null) !== 'completed') {
            return $this->unavailable('transaction_not_completed');
        }
        $occurredAt = $this->timestamp($payload['occurred_at'] ?? null);
        $observedAt = Carbon::now('UTC');
        if ($occurredAt === null || $occurredAt->greaterThan($observedAt)) {
            return $this->unavailable('event_time_invalid');
        }
        $payments = $data['payments'] ?? null;
        if (!is_array($payments) || !array_is_list($payments)) {
            return $this->unavailable('payment_attempts_missing_or_malformed');
        }
        $seen = [];
        $sum = 0;
        $latestCapture = null;
        $captures = 0;
        foreach ($payments as $payment) {
            $attemptId = is_array($payment) ? ($payment['payment_attempt_id'] ?? null) : null;
            if (!is_string($attemptId) || !preg_match('/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/Di', $attemptId)) {
                return $this->unavailable('payment_attempt_invalid');
            }
            $attemptId = strtolower($attemptId);
            if (isset($seen[$attemptId])) {
                if ($seen[$attemptId] !== $payment) {
                    return $this->unavailable('conflicting_payment_attempt');
                }
                continue;
            }
            $seen[$attemptId] = $payment;
            if (!in_array($payment['status'] ?? null, [
                'authorized', 'authorized_flagged', 'canceled', 'captured', 'error',
                'action_required', 'pending_no_action_required', 'created', 'unknown', 'dropped',
            ], true)) {
                return $this->unavailable('payment_attempt_invalid');
            }
            if (($payment['status'] ?? null) !== 'captured') {
                continue;
            }
            $amount = RevenueMetricContract::amount($payment['amount'] ?? null);
            if ($amount['minor_units'] === null || $amount['sign'] === -1) {
                return $this->unavailable('capture_amount_invalid');
            }
            $capturedAt = $this->timestamp($payment['captured_at'] ?? null);
            if ($capturedAt === null || $capturedAt->greaterThan($occurredAt) || $capturedAt->greaterThan($observedAt)) {
                return $this->unavailable('capture_time_invalid');
            }
            if ($amount['sign'] === 0) {
                continue;
            }
            $sum = RevenueMetricContract::add($sum, $amount['minor_units']);
            if ($sum === null || $sum > 9007199254740991) {
                return $this->unavailable('capture_sum_not_safely_representable');
            }
            $captures++;
            if ($latestCapture === null || $capturedAt->greaterThan($latestCapture)) {
                $latestCapture = $capturedAt;
            }
        }
        if ($captures === 0) {
            return $this->unavailable('no_positive_capture_observed');
        }

        return [
            'status' => 'available', 'contract_version' => self::VERSION,
            'currency' => $currency, 'gross_captured_minor_units' => (string) $sum,
            'captured_at' => $latestCapture->getTimestamp(), 'distinct_positive_captures' => $captures,
        ];
    }

    private function unavailable(string $reason): array
    {
        return ['status' => 'unavailable', 'contract_version' => self::VERSION, 'reason' => $reason];
    }

    private function timestamp(mixed $raw): ?Carbon
    {
        if (!is_string($raw)
            || !preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/D', $raw)) {
            return null;
        }
        $format = str_contains($raw, '.') ? '!Y-m-d\TH:i:s.uP' : '!Y-m-d\TH:i:sP';
        $date = DateTimeImmutable::createFromFormat($format, $raw);
        $errors = DateTimeImmutable::getLastErrors();
        if ($date === false || ($errors !== false && ($errors['warning_count'] > 0 || $errors['error_count'] > 0))) {
            return null;
        }
        $timestamp = Carbon::instance($date)->utc();

        return $timestamp->getTimestamp() >= 0 ? $timestamp : null;
    }
}
