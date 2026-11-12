<?php

namespace App\Http\Requests\Employees;

use App\Service\Employees\EmployeeMessenger;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/** Sending the portal link (`channel` required), or a reminder (`channel` optional, `force`). */
class SendEmployeeCaseRequest extends FormRequest
{
    use EmployeeValidationNames;

    public function rules(): array
    {
        $reminder = $this->route()?->getName() === 'employees.cases.remind';

        return [
            'channel' => [$reminder ? 'nullable' : 'required', Rule::in(EmployeeMessenger::CHANNELS)],
            'force' => ['nullable', 'boolean'],
        ];
    }
}
