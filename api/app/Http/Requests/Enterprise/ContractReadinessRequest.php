<?php

namespace App\Http\Requests\Enterprise;

use App\Service\Enterprise\EnterpriseContractReadiness;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class ContractReadinessRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'readiness_version' => ['prohibited'],
            'activation_readiness' => ['prohibited'],
            'readiness' => ['sometimes', 'array:data_use,checks'],
            'readiness.data_use' => ['sometimes', Rule::in(['pending', 'non_personal', 'sensitive_submissions'])],
            'readiness.checks' => ['sometimes', 'array:' . implode(',', EnterpriseContractReadiness::CHECKS)],
            'readiness.checks.*' => ['array:status,document_id,note_id,reason'],
            'readiness.checks.*.status' => ['required', Rule::in(['pending', 'approved', 'not_applicable', 'deferred'])],
            'readiness.checks.*.document_id' => ['nullable', 'integer', 'min:1'],
            'readiness.checks.*.note_id' => ['nullable', 'integer', 'min:1'],
            'readiness.checks.*.reason' => ['nullable', 'string', 'max:2000'],
        ];
    }
}
