<?php

namespace Database\Factories\Evidence;

use Illuminate\Database\Eloquent\Factories\Factory;

class EvidenceControlChangeFactory extends Factory
{
    protected $model = \App\Models\Evidence\EvidenceControlChange::class;

    public function definition(): array
    {
        return [
            'action' => \App\Models\Evidence\EvidenceControlChange::ACTION_RAISE_MINIMUM,
            'scope' => ['type' => 'service'],
            'parameters' => [],
            'payload_digest' => 'sha-256:' . str_repeat('b', 64),
            'safety_direction' => 'increasing',
            'status' => \App\Models\Evidence\EvidenceControlChange::STATUS_PROPOSED,
            'required_approvals' => 1,
        ];
    }
}
