<?php

namespace App\Http\Resources\Payments;

use App\Models\Payments\FormPayment;
use App\Models\Payments\PaymentAttempt;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * A response's payment, for the people who own the form.
 *
 * Facts the provider confirmed, and nothing that unlocks anything: no resume
 * token, no webhook secret, no card number beyond its last four digits. The
 * payment link is handed out by its own audited action.
 *
 * @mixin FormPayment
 */
class FormPaymentResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        /** @var PaymentAttempt|null $paid */
        $paid = $this->relationLoaded('paidAttempt') ? $this->paidAttempt : $this->paidAttempt()->first();

        return [
            'id' => $this->public_id,
            'provider' => $this->provider,
            'status' => $this->status,
            'review_reason' => $this->review_reason,
            'amount_minor' => (int) $this->amount_minor,
            'currency' => $this->currency,
            'max_installments' => (int) $this->max_installments,
            'product_name' => $this->product_name,
            'document_mode' => $this->document_mode,
            'amount_source' => $this->amount_source,
            'test_mode' => (bool) $this->test_mode,
            'created_at' => $this->created_at?->toIso8601String(),
            'resume_expires_at' => $this->resume_expires_at?->toIso8601String(),
            'paid_at' => $this->paid_at?->toIso8601String(),
            'cancelled_at' => $this->cancelled_at?->toIso8601String(),
            'expired_at' => $this->expired_at?->toIso8601String(),
            'can_copy_link' => $this->isPayable(),
            'can_cancel' => $this->isAwaiting(),
            'paid' => $paid === null ? null : self::charge($paid),
            'issues' => $this->issues(),
            'connection' => $this->whenLoaded('connection', fn () => $this->connection === null ? null : [
                'id' => $this->connection->public_id,
                'label' => $this->connection->label,
                'terminal' => $this->connection->account_identifier,
            ]),
        ];
    }

    /** What the provider confirmed about one charge. */
    public static function charge(PaymentAttempt $attempt): array
    {
        return [
            'transaction_id' => $attempt->transaction_id,
            'approval_number' => $attempt->approval_number,
            'amount_minor' => $attempt->paid_amount_minor,
            'installments' => $attempt->installments,
            'first_payment_minor' => $attempt->first_payment_minor,
            'const_payment_minor' => $attempt->const_payment_minor,
            'card_last4' => $attempt->card_last4,
            'card_brand' => $attempt->card_brand,
            'is_foreign_card' => $attempt->is_foreign_card,
            'document_type' => $attempt->document_type,
            'document_number' => $attempt->document_number,
            'document_url' => $attempt->document_url,
            'verified_at' => $attempt->verified_at?->toIso8601String(),
            'flags' => array_values((array) ($attempt->flags ?? [])),
        ];
    }

    /**
     * Charges a person has to look at in the provider's own dashboard: a
     * second charge for a paid response, or one that does not match.
     *
     * @return list<array<string, mixed>>
     */
    private function issues(): array
    {
        // The submissions table eager-loads these for a whole page at once.
        $attempts = $this->relationLoaded('issueAttempts') ? $this->issueAttempts : $this->issueAttempts()->get();

        return $attempts
            ->map(fn (PaymentAttempt $attempt) => [
                'type' => $attempt->status === PaymentAttempt::STATUS_DUPLICATE_PAID ? 'duplicate_charge' : 'amount_mismatch',
                'transaction_id' => $attempt->transaction_id,
                'amount_minor' => $attempt->paid_amount_minor,
                'verified_at' => $attempt->verified_at?->toIso8601String(),
            ])
            ->all();
    }
}
