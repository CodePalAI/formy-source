<?php

namespace Database\Factories\Payments;

use App\Models\Forms\Form;
use App\Models\Payments\FormPayment;
use App\Models\Payments\PaymentConnection;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Str;

/**
 * @extends Factory<FormPayment>
 */
class FormPaymentFactory extends Factory
{
    protected $model = FormPayment::class;

    public function definition(): array
    {
        $token = Str::random(43);

        return [
            'workspace_id' => fn (array $attributes) => Form::query()->whereKey($attributes['form_id'])->value('workspace_id'),
            'form_id' => Form::factory(),
            'form_submission_id' => null,
            'payment_connection_id' => PaymentConnection::factory(),
            'provider' => PaymentConnection::PROVIDER_CARDCOM,
            'status' => FormPayment::STATUS_AWAITING,
            'amount_minor' => 18000,
            'currency' => 'ILS',
            'max_installments' => 1,
            'product_name' => 'סדנת קרמיקה',
            'document_mode' => FormPayment::DOCUMENT_NONE,
            'amount_source' => FormPayment::SOURCE_FIXED,
            'amount_inputs' => [],
            'resume_token_hash' => FormPayment::hashToken($token),
            'resume_token' => $token,
            'resume_expires_at' => now()->addDays(14),
        ];
    }

    public function paid(): static
    {
        return $this->state(fn () => [
            'status' => FormPayment::STATUS_PAID,
            'paid_at' => now(),
            'completion_dispatched_at' => now(),
        ]);
    }

    public function expired(): static
    {
        return $this->state(fn () => [
            'status' => FormPayment::STATUS_EXPIRED,
            'resume_expires_at' => now()->subDay(),
            'expired_at' => now()->subDay(),
        ]);
    }
}
