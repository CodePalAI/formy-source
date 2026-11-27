<?php

namespace Database\Factories\Evidence;

use Illuminate\Database\Eloquent\Factories\Factory;

class EvidenceStatusNoticeFactory extends Factory
{
    protected $model = \App\Models\Evidence\EvidenceStatusNotice::class;

    public function definition(): array
    {
        return [
            'level' => \App\Models\Evidence\EvidenceStatusNotice::LEVEL_INFO,
            'message_he' => 'עדכון שירות',
            'message_en' => 'Service update',
            'posted_at' => now(),
        ];
    }
}
