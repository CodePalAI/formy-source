<?php

namespace App\Http\Requests\Employees;

use App\Models\Employees\EmployeeContractType;
use App\Models\Employees\EmployeeDocumentType;
use Closure;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * A contract type, created (POST, no file) or edited (PATCH, any subset, plus
 * the spots HR placed on its pages and `status: ready` to approve what Formy
 * read from the file).
 */
class EmployeeContractTypeRequest extends FormRequest
{
    use EmployeeValidationNames;

    public const SPOT_KEYS = ['full_name', 'id_number', 'role', 'hourly_rate', 'start_date', 'site', 'org_name', 'today'];

    public function rules(): array
    {
        $partial = $this->isMethod('PATCH');
        $workspaceId = (int) $this->workspace()->id;

        $rules = [
            'name' => [$partial ? 'sometimes' : 'required', 'string', 'min:2', 'max:200'],
            'role' => ['sometimes', 'nullable', 'string', 'max:200'],
            'hourly_rate' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:100000'],
            'summary_fields' => ['sometimes', 'nullable', 'array', 'max:2'],
            'summary_fields.*' => ['array'],
            'summary_fields.*.key' => ['required', 'string', 'max:60', 'regex:/^[\p{L}\p{N}_.\-]+$/u', 'distinct'],
            'summary_fields.*.label' => ['required', 'string', 'max:100'],
            'extra_document_type_ids' => ['sometimes', 'nullable', 'array', 'max:100'],
            'extra_document_type_ids.*' => ['integer', 'distinct', function (string $attribute, mixed $value, Closure $fail) use ($workspaceId) {
                if (! EmployeeDocumentType::query()->where('workspace_id', $workspaceId)->whereKey((int) $value)->exists()) {
                    $fail(trans('employees.validation.document_types'));
                }
            }],
            'position' => ['sometimes', 'integer', 'min:0', 'max:100000'],
        ];

        if ($partial) {
            $rules += [
                'fields' => ['sometimes', 'nullable', 'array', 'max:100'],
                'fields.*' => ['array'],
                'fields.*.key' => ['required', 'string', 'max:80', function (string $attribute, mixed $value, Closure $fail) {
                    if (! is_string($value) || ! (in_array($value, self::SPOT_KEYS, true) || preg_match('/^extra\.[\p{L}\p{N}_.\-]{1,60}$/u', $value))) {
                        $fail(trans('employees.validation.spot'));
                    }
                }],
                'fields.*.label' => ['nullable', 'string', 'max:100'],
                'fields.*.page' => ['required', 'integer', 'min:1', 'max:500'],
                'fields.*.x' => ['required', 'numeric', 'min:0', 'max:1'],
                'fields.*.y' => ['required', 'numeric', 'min:0', 'max:1'],
                'fields.*.w' => ['required', 'numeric', 'min:0', 'max:1'],
                'fields.*.h' => ['required', 'numeric', 'min:0', 'max:1'],
                'status' => ['sometimes', Rule::in([EmployeeContractType::STATUS_READY])],
            ];
        }

        return $rules;
    }

    public function messages(): array
    {
        return [
            'summary_fields.max' => trans('employees.validation.summary_fields_max'),
            'summary_fields.*.key.required' => trans('employees.validation.summary_field'),
            'summary_fields.*.label.required' => trans('employees.validation.summary_field'),
            'fields.*.page.*' => trans('employees.validation.spot'),
            'fields.*.x.*' => trans('employees.validation.spot'),
            'fields.*.y.*' => trans('employees.validation.spot'),
            'fields.*.w.*' => trans('employees.validation.spot'),
            'fields.*.h.*' => trans('employees.validation.spot'),
        ];
    }

    /** The spots as stored: `{key, label, page, x, y, w, h}`, fractions rounded to 4 places. */
    public function spots(): ?array
    {
        $fields = $this->validated('fields');
        if ($fields === null) {
            return null;
        }

        return array_values(array_map(fn (array $f) => [
            'key' => (string) $f['key'],
            'label' => isset($f['label']) && $f['label'] !== '' ? (string) $f['label'] : (string) $f['key'],
            'page' => (int) $f['page'],
            'x' => round((float) $f['x'], 4),
            'y' => round((float) $f['y'], 4),
            'w' => round((float) $f['w'], 4),
            'h' => round((float) $f['h'], 4),
        ], $fields));
    }
}
