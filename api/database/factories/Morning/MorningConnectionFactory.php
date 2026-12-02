<?php

namespace Database\Factories\Morning;

use App\Models\Morning\MorningConnection;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<MorningConnection>
 */
class MorningConnectionFactory extends Factory
{
    protected $model = MorningConnection::class;

    public function definition(): array
    {
        $email = $this->faker->unique()->safeEmail();

        return [
            'workspace_id' => Workspace::factory(),
            'name' => $email,
            'environment' => MorningConnection::ENVIRONMENT_SANDBOX,
            'auth_mode' => MorningConnection::AUTH_MODE_PARTNER,
            'morning_user_id' => $this->faker->md5(),
            'morning_email' => $email,
            'api_key_id' => $this->faker->uuid(),
            'api_key_secret' => $this->faker->sha256(),
            'status' => MorningConnection::STATUS_PENDING,
        ];
    }

    /**
     * A connection made from a pasted key, before connecting by approval
     * existed. Nothing creates these any more; tests use it to prove an old
     * row still behaves.
     */
    public function legacyApiKey(): static
    {
        return $this->state(fn () => [
            'auth_mode' => MorningConnection::AUTH_MODE_API_KEY,
            'morning_user_id' => null,
            'morning_email' => null,
        ]);
    }

    public function verified(): static
    {
        return $this->state(fn () => [
            'status' => MorningConnection::STATUS_VERIFIED,
            // Morning exposes no business-profile endpoint, so verification
            // records the fiscal facts `documents/info` does return.
            'business' => [
                'document_type' => 305,
                'vat_rate' => 0.18,
                'next_document_number' => $this->faker->numberBetween(1, 99999),
            ],
            'last_verified_at' => now(),
        ]);
    }

    public function production(): static
    {
        return $this->state(fn () => [
            'environment' => MorningConnection::ENVIRONMENT_PRODUCTION,
        ]);
    }

    public function invalid(): static
    {
        return $this->state(fn () => [
            'status' => MorningConnection::STATUS_INVALID,
            'last_error_at' => now(),
            'last_error_code' => 'unauthorized',
        ]);
    }

    public function revoked(): static
    {
        return $this->state(fn () => [
            'status' => MorningConnection::STATUS_REVOKED,
        ]);
    }
}
