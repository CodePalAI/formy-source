<?php

namespace Database\Factories\Email;

use App\Models\Email\EmailBroadcast;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Str;

class EmailBroadcastFactory extends Factory
{
    protected $model = EmailBroadcast::class;

    public function definition(): array
    {
        return [
            'name' => $this->faker->sentence(3),
            'description' => null,
            'template_key' => 'broadcast.'.Str::random(6),
            'email_segment_id' => null,
            'audience_filter' => ['all' => []],
            'status' => EmailBroadcast::STATUS_DRAFT,
            'scheduled_at' => null,
            'throttle_per_minute' => 60,
            'context' => null,
        ];
    }

    public function scheduled(?\DateTimeInterface $at = null): static
    {
        return $this->state(fn () => [
            'status' => EmailBroadcast::STATUS_SCHEDULED,
            'scheduled_at' => $at ?? now()->addHour(),
        ]);
    }

    public function sending(): static
    {
        return $this->state(fn () => [
            'status' => EmailBroadcast::STATUS_SENDING,
            'started_at' => now(),
            'audience_locked_at' => now(),
        ]);
    }
}
