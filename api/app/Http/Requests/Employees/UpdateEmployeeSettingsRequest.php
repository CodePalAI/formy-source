<?php

namespace App\Http\Requests\Employees;

use App\Service\Employees\EmployeeMessenger;
use Closure;
use Illuminate\Foundation\Http\FormRequest;

/**
 * The product's settings, any subset of them. A message template may use only
 * {שם}, {ארגון} and {קישור} (others are removed), and every template that
 * brings the hire in must keep {קישור}. Null puts the default back.
 */
class UpdateEmployeeSettingsRequest extends FormRequest
{
    use EmployeeValidationNames;

    /** Templates that must carry the link. */
    public const NEEDS_LINK = ['invite_sms', 'invite_email_body', 'reminder_sms', 'fix_sms'];

    public function rules(): array
    {
        $rules = [
            'org_name' => ['sometimes', 'nullable', 'string', 'max:200'],
            'summary_fields' => ['sometimes', 'nullable', 'array', 'max:2'],
            'summary_fields.*' => ['array'],
            'summary_fields.*.key' => ['required', 'string', 'max:60', 'regex:/^[\p{L}\p{N}_.\-]+$/u', 'distinct'],
            'summary_fields.*.label' => ['required', 'string', 'max:100'],
            'message_templates' => ['sometimes', 'nullable', 'array'],
            'link_ttl_days' => ['sometimes', 'integer', 'min:1', 'max:90'],
            'stall_days' => ['sometimes', 'integer', 'min:1', 'max:60'],
            'setup_completed' => ['sometimes', 'boolean'],
        ];

        foreach (EmployeeMessenger::TEMPLATE_KEYS as $key) {
            $max = match ($key) {
                'invite_email_subject' => 200,
                'invite_email_body' => 5000,
                default => 600,
            };
            $rules['message_templates.' . $key] = ['sometimes', 'nullable', 'string', 'max:' . $max];
            if (in_array($key, self::NEEDS_LINK, true)) {
                $rules['message_templates.' . $key][] = function (string $attribute, mixed $value, Closure $fail) {
                    if (is_string($value) && trim($value) !== '' && ! str_contains($value, EmployeeMessenger::PLACEHOLDER_LINK)) {
                        $fail(trans('employees.validation.template_link'));
                    }
                };
            }
        }

        return $rules;
    }

    public function messages(): array
    {
        return [
            'summary_fields.max' => trans('employees.validation.summary_fields_max'),
            'summary_fields.*.key.required' => trans('employees.validation.summary_field'),
            'summary_fields.*.label.required' => trans('employees.validation.summary_field'),
        ];
    }
}
