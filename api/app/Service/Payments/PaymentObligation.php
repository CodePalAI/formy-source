<?php

namespace App\Service\Payments;

use App\Models\Payments\FormPayment;

/**
 * A payment a response now owes, with the only copy of its resume token in
 * plain text: the database keeps the hash, and an encrypted copy for the
 * owner's "copy payment link".
 */
final class PaymentObligation
{
    public function __construct(
        public readonly FormPayment $payment,
        public readonly string $token,
    ) {
    }

    /** What the respondent's browser is told right after submitting. */
    public function respondentView(): array
    {
        return [
            'required' => true,
            'status' => $this->payment->status,
            'token' => $this->token,
            'amount_minor' => (int) $this->payment->amount_minor,
            'currency' => $this->payment->currency,
            'max_installments' => (int) $this->payment->max_installments,
            'product_name' => $this->payment->product_name,
            'test_mode' => (bool) $this->payment->test_mode,
            'resume_expires_at' => $this->payment->resume_expires_at?->toIso8601String(),
        ];
    }
}
