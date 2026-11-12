<?php

namespace Database\Factories\Evidence;

use Illuminate\Database\Eloquent\Factories\Factory;

class EvidenceDeliveryFactory extends Factory
{
    protected $model = \App\Models\Evidence\EvidenceDelivery::class;

    public function definition(): array
    {
        return [
            'evidence_request_id' => \App\Models\Evidence\EvidenceRequest::factory(),
            'channel' => 'session',
            'token_digest' => hash('sha256', (string) \Illuminate\Support\Str::uuid()),
            'expires_at' => now()->addDay(),
            'access_count' => 0,
        ];
    }
}
