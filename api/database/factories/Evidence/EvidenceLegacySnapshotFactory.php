<?php

namespace Database\Factories\Evidence;

use Illuminate\Database\Eloquent\Factories\Factory;

class EvidenceLegacySnapshotFactory extends Factory
{
    protected $model = \App\Models\Evidence\EvidenceLegacySnapshot::class;

    public function definition(): array
    {
        return [
            'watermark' => 0,
            'previous_watermark' => 0,
            'taken_at' => now(),
            'tree_size' => 0,
            'counts' => [],
            'status' => 'building',
        ];
    }
}
