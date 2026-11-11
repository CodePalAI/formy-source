<?php

namespace App\Http\Requests\Journey;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Validator;

abstract class JourneyRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function withValidator(Validator $validator): void
    {
        $validator->after(function (Validator $validator) {
            $allowed = array_filter(array_keys($this->rules()), fn ($key) => !str_contains($key, '.'));
            if (array_diff(array_keys($this->all()), $allowed)) {
                $validator->errors()->add('payload', 'Unknown journey fields.');
            }
        });
    }
}
