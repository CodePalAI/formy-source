<?php

namespace Database\Factories\Evidence;

use Illuminate\Database\Eloquent\Factories\Factory;

class EvidenceOutboxMessageFactory extends Factory
{
    protected $model = \App\Models\Evidence\EvidenceOutboxMessage::class;

    public function definition(): array
    {
        return [
            'topic' => 'evidence.request.advance',
            'evidence_request_id' => \App\Models\Evidence\EvidenceRequest::factory(),
            'idempotency_key' => (string) \Illuminate\Support\Str::uuid(),
            'payload' => ['request_id' => (string) \Illuminate\Support\Str::uuid7()],
            'available_at' => now(),
        ];
    }
}
