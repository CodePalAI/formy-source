<?php

namespace Database\Factories\Morning;

use App\Models\Morning\MorningDocumentIssuance;
use Illuminate\Database\Eloquent\Factories\Factory;

class MorningDocumentIssuanceFactory extends Factory
{
    protected $model = MorningDocumentIssuance::class;

    public function definition(): array
    {
        return [
            'state' => MorningDocumentIssuance::STATE_PENDING,
            'attempts' => 0,
        ];
    }

    public function succeeded(): static
    {
        return $this->state(fn () => [
            'state' => MorningDocumentIssuance::STATE_SUCCEEDED,
            'document_id' => 'doc_' . fake()->uuid(),
            'document_number' => (string) fake()->numberBetween(1000, 9999),
            'issued_at' => now(),
        ]);
    }

    public function failedSafe(): static
    {
        return $this->state(fn () => [
            'state' => MorningDocumentIssuance::STATE_FAILED_SAFE,
            'error_code' => 'rejected',
        ]);
    }

    public function uncertain(): static
    {
        return $this->state(fn () => [
            'state' => MorningDocumentIssuance::STATE_UNCERTAIN,
            'error_code' => 'uncertain',
            'review_reason' => 'uncertain_outcome',
        ]);
    }

    public function skippedPlan(): static
    {
        return $this->state(fn () => [
            'state' => MorningDocumentIssuance::STATE_SKIPPED_PLAN,
            'review_reason' => 'plan_paused',
        ]);
    }
}
