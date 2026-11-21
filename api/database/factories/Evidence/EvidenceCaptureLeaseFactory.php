<?php

namespace Database\Factories\Evidence;

use Illuminate\Database\Eloquent\Factories\Factory;

class EvidenceCaptureLeaseFactory extends Factory
{
    protected $model = \App\Models\Evidence\EvidenceCaptureLease::class;

    public function definition(): array
    {
        return [
            'epoch' => 1,
            'state' => 'running',
            'issued_at' => now(),
            'expires_at' => now()->addMinute(),
        ];
    }
}
