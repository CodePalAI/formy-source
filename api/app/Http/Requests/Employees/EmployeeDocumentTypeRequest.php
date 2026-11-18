<?php

namespace App\Http\Requests\Employees;

use App\Models\Employees\EmployeeContractType;
use App\Models\Employees\EmployeeDocumentType;
use Closure;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * A catalog entry, created (POST) or edited (PATCH, any subset). The index
 * number is unique in the workspace for good, archived entries included, and
 * the kind is fixed once a file uses the entry.
 */
class EmployeeDocumentTypeRequest extends FormRequest
{
    use EmployeeValidationNames;

    public function rules(): array
    {
        $partial = $this->isMethod('PATCH');
        $required = $partial ? 'sometimes' : 'required';
        $workspaceId = (int) $this->workspace()->id;
        $current = $this->currentType();

        return [
            'name' => [$required, 'string', 'min:2', 'max:200'],
            'key' => ['sometimes', 'nullable', 'string', 'regex:/^[a-z][a-z0-9_]{1,39}$/', function (string $attribute, mixed $value, Closure $fail) use ($workspaceId, $current) {
                if (is_string($value) && EmployeeDocumentType::query()->where('workspace_id', $workspaceId)->where('key', $value)
                    ->when($current, fn ($q) => $q->whereKeyNot($current->id))->exists()) {
                    $fail(trans('employees.validation.key_taken'));
                }
            }],
            'index_number' => [$required, 'regex:/^\d{1,6}$/', function (string $attribute, mixed $value, Closure $fail) use ($workspaceId, $current) {
                if (! is_scalar($value) || ! preg_match('/^\d{1,6}$/', (string) $value)) {
                    return;
                }
                $clash = EmployeeDocumentType::query()->where('workspace_id', $workspaceId)->where('index_number', (int) $value)
                    ->when($current, fn ($q) => $q->whereKeyNot($current->id))->first(['id', 'name']);
                if ($clash !== null) {
                    $fail(trans('employees.validation.index_taken', ['n' => (int) $value, 'name' => $clash->name]));
                }
            }],
            'kind' => [$required, Rule::in(EmployeeDocumentType::KINDS), function (string $attribute, mixed $value, Closure $fail) use ($current) {
                if ($current !== null && $value !== $current->kind && $current->items()->exists()) {
                    $fail(trans('employees.validation.kind_locked'));
                }
            }],
            'signature_mode' => ['sometimes', Rule::in(EmployeeDocumentType::SIGNATURE_MODES)],
            'requires_review' => ['sometimes', 'boolean'],
            'required_for' => ['sometimes', Rule::in([EmployeeDocumentType::REQUIRED_ALL, EmployeeDocumentType::REQUIRED_CONTRACT_TYPES])],
            'required_contract_type_ids' => ['sometimes', 'nullable', 'array', 'max:200'],
            'required_contract_type_ids.*' => ['integer', 'distinct', function (string $attribute, mixed $value, Closure $fail) use ($workspaceId) {
                if (! EmployeeContractType::query()->where('workspace_id', $workspaceId)->whereKey((int) $value)->exists()) {
                    $fail(trans('employees.validation.contract_types'));
                }
            }],
            'due_rule' => ['sometimes', 'nullable', 'array'],
            'due_rule.type' => ['required_with:due_rule', Rule::in(['before_start', 'monthly'])],
            'due_rule.days' => ['nullable', 'integer', 'min:0', 'max:365'],
            'due_rule.day' => ['nullable', 'integer', 'min:1', 'max:28'],
            'instructions' => ['sometimes', 'nullable', 'string', 'max:3000'],
            'example' => ['sometimes', 'nullable', 'string', 'max:3000'],
            'consent_text' => ['sometimes', 'nullable', 'string', 'max:3000'],
            'parts' => ['sometimes', 'nullable', 'array', 'max:6'],
            'parts.*' => ['array'],
            'parts.*.key' => ['required', 'string', 'regex:/^[a-z][a-z0-9_]{0,39}$/', 'distinct'],
            'parts.*.label' => ['required', 'string', 'max:100'],
            'parts.*.capture' => ['nullable', Rule::in(['camera', 'file', 'any'])],
            'fields' => ['sometimes', 'nullable', 'array', 'max:80'],
            'fields.*' => ['array'],
            'fields.*.type' => ['required', 'string', 'max:40'],
            'fields.*.name' => ['nullable', 'string', 'max:500'],
            'position' => ['sometimes', 'integer', 'min:0', 'max:100000'],
        ];
    }

    public function messages(): array
    {
        return [
            'index_number.regex' => trans('validation.regex', ['attribute' => trans('employees.attributes.index_number')]),
            'required_contract_type_ids.*.integer' => trans('employees.validation.contract_types'),
            'due_rule.type.*' => trans('employees.validation.due_rule'),
            'parts.*.key.*' => trans('employees.validation.parts'),
            'fields.*.type.*' => trans('employees.validation.fields'),
        ];
    }

    /** The entry being edited, inside this workspace (null when creating). */
    public function currentType(): ?EmployeeDocumentType
    {
        $id = $this->route('documentType');
        if ($id === null) {
            return null;
        }

        return EmployeeDocumentType::query()->where('workspace_id', $this->workspace()->id)->find((int) $id);
    }
}
