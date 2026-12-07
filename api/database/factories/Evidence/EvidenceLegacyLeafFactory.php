<?php

namespace Database\Factories\Evidence;

use Illuminate\Database\Eloquent\Factories\Factory;

class EvidenceLegacyLeafFactory extends Factory
{
    protected $model = \App\Models\Evidence\EvidenceLegacyLeaf::class;

    public function definition(): array
    {
        return [
            'evidence_legacy_snapshot_id' => \App\Models\Evidence\EvidenceLegacySnapshot::factory(),
            'form_submission_id' => 1,
            'submission_ref' => (string) \Illuminate\Support\Str::uuid7(),
            'evidence_digest' => 'sha-256:' . str_repeat('d', 64),
            'seal_status' => 'standard',
            'nonce' => \Illuminate\Support\Str::random(32),
            'leaf_index' => 0,
        ];
    }
}
