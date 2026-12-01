<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class SupportContactRequest extends FormRequest
{
    public const TOPICS = ['support', 'billing', 'sales', 'feedback', 'other'];

    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'request_id' => ['required', 'uuid'],
            'email' => ['required', 'email:rfc', 'max:190'],
            'name' => ['nullable', 'string', 'max:120', 'not_regex:/[\r\n]/'],
            'topic' => ['required', Rule::in(self::TOPICS)],
            'message' => ['required', 'string', 'min:5', 'max:5000'],
            // Route name only: no URLs, query strings, reset tokens, or form answers.
            'page' => ['nullable', 'string', 'max:120', 'regex:/\A[a-zA-Z0-9_-]+\z/'],
            'website' => ['nullable', 'string', 'size:0'],
        ];
    }

    public function messages(): array
    {
        return ['website.size' => trans('messages.form.honeypot')];
    }
}
