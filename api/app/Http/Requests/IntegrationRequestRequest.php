<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * In-app "request an integration we don't have yet" submission, sent from
 * the integration catalogue modal.
 *
 * Deliberately tiny: the endpoint is authenticated, so the requester's
 * identity comes from the session rather than from fields we would
 * otherwise have to ask a logged-in user to retype.
 */
class IntegrationRequestRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'tool' => ['required', 'string', 'max:120'],
            'details' => ['nullable', 'string', 'max:2000'],
            'form_id' => ['nullable', 'integer'],
        ];
    }
}
