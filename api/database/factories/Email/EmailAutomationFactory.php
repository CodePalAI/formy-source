<?php

namespace Database\Factories\Email;

use App\Models\Email\EmailAutomation;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Str;

class EmailAutomationFactory extends Factory
{
    protected $model = EmailAutomation::class;

    public function definition(): array
    {
        return [
            'key' => 'test.' . Str::random(8),
            'name' => $this->faker->sentence(3),
            'description' => null,
            'trigger_event' => 'user.registered',
            'trigger_filters' => null,
            'exit_events' => null,
            'reentry_policy' => EmailAutomation::REENTRY_ONCE,
            'quiet_hours' => null,
            'status' => EmailAutomation::STATUS_ACTIVE,
        ];
    }

    public function shadow(): static
    {
        return $this->state(fn () => ['status' => EmailAutomation::STATUS_SHADOW]);
    }

    public function draft(): static
    {
        return $this->state(fn () => ['status' => EmailAutomation::STATUS_DRAFT]);
    }

    public function paused(): static
    {
        return $this->state(fn () => ['status' => EmailAutomation::STATUS_PAUSED]);
    }
}
