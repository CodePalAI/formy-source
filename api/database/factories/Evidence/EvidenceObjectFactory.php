<?php

namespace Database\Factories\Evidence;

use Illuminate\Database\Eloquent\Factories\Factory;

class EvidenceObjectFactory extends Factory
{
    protected $model = \App\Models\Evidence\EvidenceObject::class;

    public function definition(): array
    {
        return [
            'evidence_request_id' => \App\Models\Evidence\EvidenceRequest::factory(),
            'role' => 'approval_input',
            'name' => 'approval.json',
            'media_type' => 'application/json',
            'bytes' => 2,
            'digest' => 'sha-256:' . str_repeat('a', 64),
            'disk' => 'local',
            'path' => 'evidence/test/approval.json',
            'plane_state' => 'staged',
        ];
    }
}
