<?php

namespace App\Http\Requests\Employees;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * The hire hands an item in. What the body must hold depends on the item's
 * kind (answers, files, the pension choice, the contract confirmation); the
 * portal controller checks that, this only checks the shapes.
 */
class PortalSubmitRequest extends FormRequest
{
    use EmployeeValidationNames;
    use OpensPortalItem;

    /** A 300KB PNG as a data URL. */
    public const SIGNATURE_MAX_BYTES = 307200;

    public function rules(): array
    {
        return [
            'answers' => ['nullable', 'array'],
            'signature' => ['nullable', 'string', 'max:' . (int) ceil(self::SIGNATURE_MAX_BYTES * 4 / 3 + 64)],
            'confirmed' => ['nullable', 'boolean'],
            'combined' => ['nullable', 'boolean'],
            'mode' => ['nullable', Rule::in(['existing', 'choose'])],
            'fund_name' => ['nullable', 'required_if:mode,choose', 'string', 'min:2', 'max:120'],
        ];
    }

    public function messages(): array
    {
        return [
            'signature.max' => trans('employees.portal.signature_too_large'),
            'fund_name.required_if' => trans('employees.portal.fund_required'),
        ];
    }
}
