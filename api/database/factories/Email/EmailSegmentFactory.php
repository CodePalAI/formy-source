<?php

namespace Database\Factories\Email;

use App\Models\Email\EmailSegment;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Str;

class EmailSegmentFactory extends Factory
{
    protected $model = EmailSegment::class;

    public function definition(): array
    {
        return [
            'key' => 'segment.'.Str::random(8),
            'name' => $this->faker->sentence(3),
            'description' => null,
            'entity' => 'user',
            'filter' => ['all' => []],
            'is_system' => false,
        ];
    }

    public function forFilter(array $clauses): static
    {
        return $this->state(fn () => ['filter' => ['all' => $clauses]]);
    }

    public function system(): static
    {
        return $this->state(fn () => ['is_system' => true]);
    }
}
