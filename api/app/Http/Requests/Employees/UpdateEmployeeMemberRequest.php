<?php

namespace App\Http\Requests\Employees;

use App\Models\Employees\EmployeeMemberRole;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/** A member's product role; null goes back to the default from their workspace role. */
class UpdateEmployeeMemberRequest extends FormRequest
{
    use EmployeeValidationNames;

    public function rules(): array
    {
        return [
            'role' => ['present', 'nullable', Rule::in(EmployeeMemberRole::ROLES)],
        ];
    }
}
