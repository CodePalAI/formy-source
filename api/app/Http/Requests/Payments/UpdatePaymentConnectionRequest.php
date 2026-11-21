<?php

namespace App\Http\Requests\Payments;

use Illuminate\Foundation\Http\FormRequest;

/** A new label, a new API name for the same terminal, or both. */
class UpdatePaymentConnectionRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'label' => ['required_without:api_name', 'nullable', 'string', 'max:120'],
            'api_name' => ['required_without:label', 'nullable', 'string', 'max:200'],
        ];
    }
}
