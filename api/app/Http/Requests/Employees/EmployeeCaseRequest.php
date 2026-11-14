<?php

namespace App\Http\Requests\Employees;

use App\Rules\IsraeliIdNumber;
use App\Service\Employees\EmployeeMessenger;
use App\Service\Employees\IsraeliId;
use App\Services\Messaging\PhoneNumber;
use Closure;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * Creating (POST) or editing (PATCH, every field optional) a hire's file.
 * The phone must be an Israeli mobile and is kept as E.164; the ID number
 * must pass its check digit and is kept as nine digits.
 */
class EmployeeCaseRequest extends FormRequest
{
    use EmployeeValidationNames;

    public const FIELDS = ['full_name', 'id_number', 'phone', 'email', 'contract_type_id', 'role', 'hourly_rate', 'start_date', 'site', 'owner_user_id', 'notes', 'extra'];

    public function rules(): array
    {
        return self::caseRules((int) $this->workspace()->id, $this->isMethod('PATCH'));
    }

    /** The rules of one file's fields, shared with the bulk import's rows. */
    public static function caseRules(int $workspaceId, bool $partial = false, bool $withSend = true): array
    {
        $required = $partial ? 'sometimes' : 'required';

        $rules = [
            'full_name' => [$required, 'string', 'min:2', 'max:200'],
            'id_number' => [$required, 'string', 'max:20', new IsraeliIdNumber()],
            'phone' => ['nullable', 'string', 'max:30', self::mobileRule()],
            'email' => ['nullable', 'string', 'email', 'max:255'],
            'contract_type_id' => [$required, 'integer', Rule::exists('employee_contract_types', 'id')
                ->where('workspace_id', $workspaceId)->whereNull('archived_at')],
            'role' => ['nullable', 'string', 'max:200'],
            'hourly_rate' => ['nullable', 'numeric', 'min:0', 'max:100000'],
            'start_date' => ['nullable', 'date_format:Y-m-d'],
            'site' => ['nullable', 'string', 'max:200'],
            'owner_user_id' => ['nullable', 'integer', Rule::exists('user_workspace', 'user_id')->where('workspace_id', $workspaceId)],
            'notes' => ['nullable', 'string', 'max:5000'],
            'extra' => ['nullable', 'array', 'max:30'],
            'extra.*' => ['nullable', 'max:500', function (string $attribute, mixed $value, Closure $fail) {
                if ($value !== null && ! is_scalar($value)) {
                    $fail(trans('employees.validation.extra'));
                }
            }],
        ];

        if ($withSend && ! $partial) {
            $rules['send'] = ['nullable', Rule::in(EmployeeMessenger::CHANNELS)];
            $rules['phone'][] = 'required_if:send,sms,whatsapp';
            $rules['email'][] = 'required_if:send,email';
        }

        return $rules;
    }

    public function messages(): array
    {
        return self::caseMessages();
    }

    public static function caseMessages(): array
    {
        return [
            'phone.required_if' => trans('employees.validation.phone_for_channel'),
            'email.required_if' => trans('employees.validation.email_for_channel'),
            'contract_type_id.exists' => trans('employees.validation.contract_type'),
            'owner_user_id.exists' => trans('employees.validation.owner'),
        ];
    }

    public static function mobileRule(): Closure
    {
        return function (string $attribute, mixed $value, Closure $fail) {
            if ($value === null || $value === '') {
                return;
            }
            $phone = is_string($value) ? PhoneNumber::parse($value, 'IL') : null;
            if ($phone === null || $phone->region !== 'IL' || ! $phone->smsCapable) {
                $fail(trans('employees.validation.phone'));
            }
        };
    }

    /**
     * The validated fields, normalised for storage: nine-digit ID, E.164
     * phone, trimmed text, extra values as strings.
     */
    public function caseData(): array
    {
        return self::normalise($this->safe()->only(self::FIELDS));
    }

    public static function normalise(array $data): array
    {
        foreach (['full_name', 'role', 'site', 'notes', 'email'] as $key) {
            if (array_key_exists($key, $data) && is_string($data[$key])) {
                $data[$key] = trim($data[$key]) === '' ? null : trim($data[$key]);
            }
        }
        if (array_key_exists('full_name', $data) && is_string($data['full_name'])) {
            $data['full_name'] = preg_replace('/\s+/u', ' ', $data['full_name']);
        }
        if (array_key_exists('id_number', $data)) {
            $data['id_number'] = IsraeliId::normalize((string) $data['id_number']);
        }
        if (array_key_exists('phone', $data)) {
            $data['phone'] = filled($data['phone']) ? PhoneNumber::parse((string) $data['phone'], 'IL')?->e164 : null;
        }
        if (array_key_exists('email', $data) && is_string($data['email'])) {
            $data['email'] = mb_strtolower($data['email']);
        }
        if (array_key_exists('extra', $data)) {
            $extra = [];
            foreach ((array) $data['extra'] as $key => $value) {
                if (is_string($key) && $key !== '' && $value !== null && trim((string) $value) !== '') {
                    $extra[mb_substr($key, 0, 60)] = trim((string) $value);
                }
            }
            $data['extra'] = $extra === [] ? null : $extra;
        }
        foreach (['contract_type_id', 'owner_user_id'] as $key) {
            if (array_key_exists($key, $data) && $data[$key] !== null) {
                $data[$key] = (int) $data[$key];
            }
        }

        return $data;
    }
}
