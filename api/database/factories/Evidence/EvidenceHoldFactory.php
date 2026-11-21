<?php

namespace Database\Factories\Evidence;

use Illuminate\Database\Eloquent\Factories\Factory;

class EvidenceHoldFactory extends Factory
{
    protected $model = \App\Models\Evidence\EvidenceHold::class;

    public function definition(): array
    {
        return [
            'scope_type' => 'request',
            'scope_ref' => (string) \Illuminate\Support\Str::uuid7(),
            'reason_code' => 'litigation',
            'placed_by' => ['role' => 'admin'],
            'placed_at' => now(),
        ];
    }
}
