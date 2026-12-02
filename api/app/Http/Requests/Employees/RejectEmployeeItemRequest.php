<?php

namespace App\Http\Requests\Employees;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/** Returning an item to the hire for a fix, with the reason they will read. */
class RejectEmployeeItemRequest extends FormRequest
{
    use EmployeeValidationNames;

    public function rules(): array
    {
        return [
            'reason' => ['required', 'string', 'min:3', 'max:500'],
            'notify' => ['nullable', Rule::in(['sms', 'email', 'whatsapp', 'copy', 'none'])],
        ];
    }
}
