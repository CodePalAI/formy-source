<?php

namespace Database\Factories\Email;

use App\Models\Email\EmailAutomation;
use App\Models\Email\EmailAutomationRun;
use App\Models\User;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Str;

class EmailAutomationRunFactory extends Factory
{
    protected $model = EmailAutomationRun::class;

    public function definition(): array
    {
        return [
            'email_automation_id' => EmailAutomation::factory(),
            'user_id' => User::factory(),
            'email' => fn (array $attributes) => User::find($attributes['user_id'])?->email
                ?? $this->faker->safeEmail(),
            'status' => EmailAutomationRun::STATUS_ACTIVE,
            'current_position' => 0,
            'next_run_at' => null,
            'context' => [],
            // Unique at the database level, and the guarantee that nobody gets
            // the same journey twice. A shared default would make every second
            // run in a test silently fail to insert.
            'dedupe_key' => fn () => (string) Str::uuid(),
        ];
    }

    public function completed(): static
    {
        return $this->state(fn () => [
            'status' => EmailAutomationRun::STATUS_COMPLETED,
            'completed_at' => now(),
            'next_run_at' => null,
        ]);
    }

    public function exited(string $reason = 'test'): static
    {
        return $this->state(fn () => [
            'status' => EmailAutomationRun::STATUS_EXITED,
            'exit_reason' => $reason,
            'completed_at' => now(),
            'next_run_at' => null,
        ]);
    }

    public function converted(string $event = 'form.first_submission'): static
    {
        return $this->state(fn () => [
            'converted_at' => now(),
            'conversion_event' => $event,
        ]);
    }

    /**
     * Sitting on a step, the way a run mid-journey actually looks.
     */
    public function atPosition(int $position): static
    {
        return $this->state(fn () => ['current_position' => $position]);
    }
}
