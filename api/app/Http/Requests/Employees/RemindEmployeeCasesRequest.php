<?php

namespace App\Http\Requests\Employees;

use App\Service\Employees\EmployeeMessenger;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/** A reminder to many files at once (the register's bulk action). */
class RemindEmployeeCasesRequest extends FormRequest
{
    use EmployeeValidationNames;

    public const MAX = 200;

    public function rules(): array
    {
        return [
            'case_ids' => ['required', 'array', 'min:1', 'max:' . self::MAX],
            'case_ids.*' => ['integer', 'min:1', 'distinct'],
            'channel' => ['nullable', Rule::in(EmployeeMessenger::CHANNELS)],
            'force' => ['nullable', 'boolean'],
        ];
    }

    public function messages(): array
    {
        return ['case_ids.max' => trans('employees.validation.case_ids_max', ['max' => self::MAX])];
    }
}
