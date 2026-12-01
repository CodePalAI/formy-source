<?php

namespace Database\Factories\Evidence;

use Illuminate\Database\Eloquent\Factories\Factory;

class EvidenceIncidentNoticeFactory extends Factory
{
    protected $model = \App\Models\Evidence\EvidenceIncidentNotice::class;

    public function definition(): array
    {
        return [
            'kind' => 'privacy_protection_authority',
            'body' => 'נוסח הודעה',
            'prepared_at' => now(),
        ];
    }
}
