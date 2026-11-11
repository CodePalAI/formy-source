<?php

namespace App\Http\Requests\Auth;

use App\Service\OAuth\OAuthFlowOrchestrator;
use Illuminate\Foundation\Http\FormRequest;

class OAuthRedirectRequest extends FormRequest
{
    /**
     * Determine if the user is authorized to make this request.
     */
    public function authorize(): bool
    {
        return true;
    }

    /**
     * Get the validation rules that apply to the request.
     */
    public function rules(): array
    {
        return [
            'intent' => 'required|in:' . implode(',', OAuthFlowOrchestrator::INTENTS),
            'invite_token' => 'sometimes|string',
            'intention' => 'sometimes|string',
            'autoClose' => 'sometimes|boolean',
            'utm_data' => 'sometimes|array',
            'acquisition' => 'sometimes|array',
            // Sanitised by SignupRefAttribution rather than rejected here.
            'signup_ref' => 'sometimes|nullable',
        ];
    }

    /**
     * Get custom messages for validator errors.
     */
    public function messages(): array
    {
        return [
            'intent.required' => trans('validation.oauth_redirect.intent_required'),
            'intent.in' => trans('validation.oauth_redirect.intent_invalid'),
        ];
    }
}
