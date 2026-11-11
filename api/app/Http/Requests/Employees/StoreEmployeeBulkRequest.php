<?php

namespace App\Http\Requests\Employees;

use App\Service\Employees\BulkSheetParser;
use App\Service\Employees\EmployeeMessenger;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * The confirmed import. Only the envelope is checked here; each row is
 * validated on its own so the good rows are created and the bad ones reported.
 */
class StoreEmployeeBulkRequest extends FormRequest
{
    use EmployeeValidationNames;

    public function rules(): array
    {
        return [
            'rows' => ['required', 'array', 'min:1', 'max:' . BulkSheetParser::MAX_ROWS],
            'rows.*' => ['array'],
            'send' => ['nullable', Rule::in(EmployeeMessenger::CHANNELS)],
            'batch' => ['nullable', 'string', 'max:100'],
        ];
    }

    public function messages(): array
    {
        return ['rows.max' => trans('employees.bulk.too_many_rows', ['max' => BulkSheetParser::MAX_ROWS])];
    }
}
