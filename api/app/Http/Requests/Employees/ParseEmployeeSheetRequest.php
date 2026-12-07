<?php

namespace App\Http\Requests\Employees;

use Illuminate\Foundation\Http\FormRequest;

/** A list of hires to import: an Excel/CSV file, or a table pasted from Excel. */
class ParseEmployeeSheetRequest extends FormRequest
{
    use EmployeeValidationNames;

    public function rules(): array
    {
        return [
            'file' => ['nullable', 'required_without:text', 'file', 'max:2048', 'mimes:xlsx,xls,csv,txt'],
            'text' => ['nullable', 'required_without:file', 'string', 'max:1000000'],
        ];
    }

    public function messages(): array
    {
        return [
            'file.required_without' => trans('employees.bulk.file_or_text'),
            'text.required_without' => trans('employees.bulk.file_or_text'),
        ];
    }
}
