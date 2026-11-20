<?php

namespace Database\Factories\Payments;

use App\Models\Payments\PaymentConnection;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<PaymentConnection>
 */
class PaymentConnectionFactory extends Factory
{
    protected $model = PaymentConnection::class;

    public function definition(): array
    {
        $terminal = (string) $this->faker->unique()->numberBetween(100000, 999999);

        return [
            'workspace_id' => Workspace::factory(),
            'provider' => PaymentConnection::PROVIDER_CARDCOM,
            'label' => 'קארדקום · מסוף '.$terminal,
            'account_identifier' => $terminal,
            'credentials' => ['api_name' => $this->faker->regexify('[a-z]{6}[0-9]{2}')],
            'environment' => PaymentConnection::ENVIRONMENT_LIVE,
            'status' => PaymentConnection::STATUS_VERIFIED,
            'last_checked_at' => now(),
        ];
    }

    public function pending(): static
    {
        return $this->state(fn () => ['status' => PaymentConnection::STATUS_PENDING, 'last_checked_at' => null]);
    }

    public function invalid(): static
    {
        return $this->state(fn () => [
            'status' => PaymentConnection::STATUS_INVALID,
            'last_error_code' => 'invalid_credentials',
            'invalid_since' => now(),
        ]);
    }

    public function revoked(): static
    {
        return $this->state(fn () => [
            'status' => PaymentConnection::STATUS_REVOKED,
            'revoked_at' => now(),
        ]);
    }

    /** Cardcom's shared public test terminal. */
    public function testTerminal(): static
    {
        return $this->state(fn () => [
            'label' => 'מסוף הבדיקות של קארדקום',
            'account_identifier' => '1000',
            'credentials' => ['api_name' => 'cardtest26'],
            'environment' => PaymentConnection::ENVIRONMENT_TEST,
        ]);
    }
}
