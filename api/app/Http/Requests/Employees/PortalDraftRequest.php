<?php

namespace App\Http\Requests\Employees;

use Illuminate\Foundation\Http\FormRequest;

/** The portal's autosave of an item the hire is still filling in. */
class PortalDraftRequest extends FormRequest
{
    use EmployeeValidationNames;
    use OpensPortalItem;

    public const MAX_BYTES = 65536;

    public function rules(): array
    {
        return [
            'draft' => ['present', 'nullable', 'array'],
        ];
    }

    public function after(): array
    {
        return [function ($validator) {
            if (strlen((string) json_encode($this->input('draft'))) > self::MAX_BYTES) {
                $validator->errors()->add('draft', trans('employees.portal.draft_too_large'));
            }
        }];
    }
}
