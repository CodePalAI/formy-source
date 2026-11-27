<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Payments\FormPayment;
use App\Models\Payments\PaymentAttempt;

class SubmissionExportQuery
{
    /**
     * Where a response's payment stands. "not_paid" is a request that ended
     * without a payment (expired or cancelled); "needs_review" also catches
     * a paid response with a second or mismatched charge to look at.
     */
    public const PAYMENT_FILTERS = ['all', 'paid', 'awaiting_payment', 'not_paid', 'needs_review'];

    public static function forForm(Form $form, array $submissionIds = [], ?string $search = null, string $status = 'all', string $payment = 'all')
    {
        $query = $form->submissions();

        if ($submissionIds !== []) {
            $query->whereIn('id', $submissionIds);
        }

        // Keep the listing and exports on exactly the same value-only search.
        if (!empty($search)) {
            $driver = $query->getConnection()->getDriverName();
            if ($driver === 'mysql') {
                $query->whereRaw("JSON_SEARCH(data, 'one', ?) IS NOT NULL", ["%{$search}%"]);
            } elseif ($driver === 'sqlite') {
                $query->whereRaw('EXISTS (SELECT 1 FROM json_each(data) WHERE CAST(value AS TEXT) LIKE ?)', ["%{$search}%"]);
            } else {
                $query->whereRaw('EXISTS (SELECT 1 FROM jsonb_each_text(data) AS kv(key, value) WHERE kv.value ILIKE ?)', ["%{$search}%"]);
            }
        }

        if ($status === FormSubmission::STATUS_COMPLETED) {
            $query->where('status', '!=', FormSubmission::STATUS_PARTIAL);
        } elseif ($status === FormSubmission::STATUS_PARTIAL) {
            $query->where('status', FormSubmission::STATUS_PARTIAL);
        }

        if ($payment !== 'all' && in_array($payment, self::PAYMENT_FILTERS, true)) {
            $query->whereHas('payment', fn ($payments) => self::paymentStanding($payments, $payment));
        }

        return $query->orderByDesc('created_at')->orderByDesc('id');
    }

    private static function paymentStanding($payments, string $filter): void
    {
        match ($filter) {
            'paid' => $payments->where('status', FormPayment::STATUS_PAID),
            'awaiting_payment' => $payments->where('status', FormPayment::STATUS_AWAITING),
            'not_paid' => $payments->whereIn('status', [FormPayment::STATUS_EXPIRED, FormPayment::STATUS_CANCELLED]),
            'needs_review' => $payments->where(fn ($review) => $review
                ->where('status', FormPayment::STATUS_NEEDS_REVIEW)
                ->orWhereHas('attempts', fn ($attempts) => $attempts->whereIn('status', PaymentAttempt::ISSUE_STATUSES))),
        };
    }
}
