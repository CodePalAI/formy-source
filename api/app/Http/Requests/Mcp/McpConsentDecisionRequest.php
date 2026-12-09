<?php

namespace App\Http\Requests\Mcp;

use App\Service\Mcp\Auth\McpOAuthException;
use Illuminate\Contracts\Validation\Validator;
use Illuminate\Foundation\Http\FormRequest;

final class McpConsentDecisionRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'decision' => 'required|in:approve,deny',
            'decision_token' => 'required|string|size:64',
            'authority' => 'required_if:decision,approve|array',
            'connection_id' => 'sometimes|uuid',
            'consent_version' => 'required_with:connection_id|integer|min:1',
        ];
    }

    protected function failedValidation(Validator $validator): never
    {
        throw new McpOAuthException('invalid_request', 422);
    }
}
