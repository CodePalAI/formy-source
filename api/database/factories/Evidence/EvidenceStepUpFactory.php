<?php

namespace Database\Factories\Evidence;

use Illuminate\Database\Eloquent\Factories\Factory;

class EvidenceStepUpFactory extends Factory
{
    protected $model = \App\Models\Evidence\EvidenceStepUp::class;

    public function definition(): array
    {
        return [
            'user_id' => \App\Models\User::factory(),
            'purpose' => \App\Models\Evidence\EvidenceStepUp::PURPOSE_PAUSE,
            'payload_digest' => 'sha-256:' . str_repeat('c', 64),
            'verified_at' => now(),
            'expires_at' => now()->addMinutes(5),
        ];
    }
}
