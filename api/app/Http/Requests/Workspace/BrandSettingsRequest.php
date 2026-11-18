<?php

namespace App\Http\Requests\Workspace;

use App\Models\Forms\Form;
use App\Models\Workspace;
use App\Service\Forms\FormBrand;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Validator;

/**
 * The workspace brand: what every form in the workspace inherits unless it
 * chose its own. Each part may be null (not set); the stored shape is the one
 * `FormBrand::normalizeBrand` makes.
 */
class BrandSettingsRequest extends FormRequest
{
    public Workspace $workspace;

    public function __construct(Request $request)
    {
        $this->workspace = $request->route('workspace');
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'logo_picture' => ['present', 'nullable', 'string', 'max:' . FormBrand::URL_MAX, 'url:http,https'],
            'color' => ['present', 'nullable', 'string', 'regex:/^#([0-9a-f]{3}|[0-9a-f]{6})$/i'],
            'font_family' => ['present', 'nullable', 'string', Rule::in(Form::FONT_FAMILIES)],
            'page_background' => ['present', 'nullable', 'array'],
            'letterhead' => ['present', 'nullable', 'array'],
        ];
    }

    public function withValidator(Validator $validator): void
    {
        $validator->after(function (Validator $validator) {
            $data = $this->all();
            if (is_array($data['page_background'] ?? null) && FormBrand::normalizePageBackground($data['page_background']) === null) {
                $validator->errors()->add('page_background', trans('validation.workspace_brand.page_background'));
            }
            if (is_array($data['letterhead'] ?? null) && FormBrand::normalizeLetterhead($data['letterhead']) === null) {
                $validator->errors()->add('letterhead', trans('validation.workspace_brand.letterhead'));
            }
        });
    }

    /** The brand to store, or null for none. */
    public function brand(): ?array
    {
        return FormBrand::normalizeBrand($this->validated());
    }
}
