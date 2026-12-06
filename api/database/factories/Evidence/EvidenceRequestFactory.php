<?php

namespace Database\Factories\Evidence;

use Illuminate\Database\Eloquent\Factories\Factory;

class EvidenceRequestFactory extends Factory
{
    protected $model = \App\Models\Evidence\EvidenceRequest::class;

    public function definition(): array
    {
        return [
            'workspace_id' => 1,
            'form_id' => 1,
            'profile' => \App\Models\Evidence\EvidenceRequest::PROFILE_PROTECTED,
            'environment' => 'test',
            'status' => \App\Models\Evidence\EvidenceRequest::STATUS_APPROVAL_RECORDED,
            'purpose_code' => 'business_agreement',
            'allowlist_version' => 'allowlist/v1',
            'signer_capacity' => 'self',
            'completion_id' => (string) \Illuminate\Support\Str::uuid7(),
        ];
    }
}
