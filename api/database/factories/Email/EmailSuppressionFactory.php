<?php

namespace Database\Factories\Email;

use App\Models\Email\EmailSuppression;
use Illuminate\Database\Eloquent\Factories\Factory;

class EmailSuppressionFactory extends Factory
{
    protected $model = EmailSuppression::class;

    public function definition(): array
    {
        return [
            'email' => $this->faker->unique()->safeEmail(),
            'scope' => EmailSuppression::SCOPE_OPTIONAL,
            'reason' => EmailSuppression::REASON_UNSUBSCRIBE,
            'source' => 'link',
        ];
    }

    public function hardBounce(): static
    {
        return $this->state(fn () => [
            'scope' => EmailSuppression::SCOPE_ALL,
            'reason' => EmailSuppression::REASON_HARD_BOUNCE,
            'source' => 'ses',
        ]);
    }

    public function complaint(): static
    {
        return $this->state(fn () => [
            'scope' => EmailSuppression::SCOPE_OPTIONAL,
            'reason' => EmailSuppression::REASON_COMPLAINT,
            'source' => 'ses',
        ]);
    }

    public function expired(): static
    {
        return $this->state(fn () => ['expires_at' => now()->subDay()]);
    }
}
