<?php

namespace Database\Factories\Payments;

use App\Models\Payments\FormPayment;
use App\Models\Payments\PaymentAttempt;
use App\Models\Payments\PaymentConnection;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Str;

/**
 * @extends Factory<PaymentAttempt>
 */
class PaymentAttemptFactory extends Factory
{
    protected $model = PaymentAttempt::class;

    public function definition(): array
    {
        return [
            'public_id' => 'pa_'.Str::random(32),
            'form_payment_id' => FormPayment::factory(),
            'payment_connection_id' => fn (array $attributes) => FormPayment::query()
                ->whereKey($attributes['form_payment_id'])->value('payment_connection_id'),
            'provider' => PaymentConnection::PROVIDER_CARDCOM,
            'provider_session_id' => (string) Str::uuid(),
            'webhook_token_hash' => PaymentAttempt::hashToken(Str::random(43)),
            'status' => PaymentAttempt::STATUS_OPEN,
            'amount_minor' => fn (array $attributes) => (int) FormPayment::query()
                ->whereKey($attributes['form_payment_id'])->value('amount_minor'),
            'currency' => 'ILS',
            'max_installments' => 1,
            'expires_at' => now()->addHours(24),
            'next_verification_at' => now()->addMinutes(2),
        ];
    }
}
