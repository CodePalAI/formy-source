<?php

namespace App\Http\Requests\Employees;

use App\Models\Employees\EmployeeCase;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/** The register's filters, search, sort and page. */
class EmployeeCaseIndexRequest extends FormRequest
{
    use EmployeeValidationNames;

    public function rules(): array
    {
        return [
            'status' => ['nullable', Rule::in([...EmployeeCase::STATUSES, 'active'])],
            'contract_type_id' => ['nullable', 'integer', 'min:1'],
            'site' => ['nullable', 'string', 'max:200'],
            'q' => ['nullable', 'string', 'max:200'],
            'attention' => ['nullable', 'boolean'],
            'sort' => ['nullable', Rule::in(['recent', 'name', 'status', 'start_date'])],
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:100'],
        ];
    }
}
