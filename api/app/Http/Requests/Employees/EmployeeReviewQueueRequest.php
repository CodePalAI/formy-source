<?php

namespace App\Http\Requests\Employees;

use Illuminate\Foundation\Http\FormRequest;

class EmployeeReviewQueueRequest extends FormRequest
{
    use EmployeeValidationNames;

    public function rules(): array
    {
        return [
            'contract_type_id' => ['nullable', 'integer', 'min:1'],
            'document_type_id' => ['nullable', 'integer', 'min:1'],
            'q' => ['nullable', 'string', 'max:200'],
        ];
    }
}
