<?php

namespace App\Http\Requests\Employees;

use Illuminate\Foundation\Http\FormRequest;

/** The organisation's logo for the portal, emails and the summary. No SVG. */
class UploadEmployeeLogoRequest extends FormRequest
{
    use EmployeeValidationNames;

    public function rules(): array
    {
        return [
            'logo' => ['required', 'file', 'max:1024', 'mimes:png,jpg,jpeg,webp', 'mimetypes:image/png,image/jpeg,image/webp'],
        ];
    }
}
