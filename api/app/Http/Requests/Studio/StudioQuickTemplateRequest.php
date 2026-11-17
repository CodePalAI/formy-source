<?php

namespace App\Http\Requests\Studio;

use App\Service\Studio\StudioTemplates;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * The quick builder's fields: for its live preview, for a new quick
 * template (with `name_he`), and for a template's changes
 * ({@see UpdateStudioTemplateRequest}).
 */
class StudioQuickTemplateRequest extends FormRequest
{
    public function rules(): array
    {
        return self::fieldRules() + [
            'name_he' => [$this->routeIs('studio.templates.quick') ? 'required' : 'nullable', 'string', 'max:120'],
        ];
    }

    public function messages(): array
    {
        return self::fieldMessages();
    }

    protected function prepareForValidation(): void
    {
        $this->merge(self::normalized($this->all()));
    }

    /**
     * An accent as the lists keep it: lower-case "#rrggbb", whatever case was
     * sent, and one the builder offered before as the one it became.
     *
     * @param  array<string, mixed>  $input
     * @return array<string, mixed>
     */
    public static function normalized(array $input): array
    {
        if (! is_string($input['accent'] ?? null)) {
            return [];
        }
        $accent = strtolower(trim($input['accent']));

        return ['accent' => StudioTemplates::accent($accent)];
    }

    /**
     * @return array<string, mixed>
     */
    public static function fieldRules(): array
    {
        return [
            'org_name_he' => ['nullable', 'string', 'max:200'],
            'logo_asset_id' => ['nullable', 'string', 'uuid'],
            'logo_alt_he' => ['nullable', 'string', 'max:200'],
            'lines' => ['nullable', 'array', 'max:' . StudioTemplates::MAX_LINES],
            'lines.*' => ['nullable', 'string', 'max:120'],
            'footer_he' => ['nullable', 'string', 'max:200'],
            'declaration_he' => ['nullable', 'string', 'max:2000'],
            'page_size' => ['nullable', 'string', Rule::in(['A4', 'Letter'])],
            'form_code_prefix' => ['nullable', 'string', 'max:' . (int) config('studio.templates.quick.form_code_prefix_max', 12)],
            'header_layout' => ['nullable', 'string', Rule::in((array) config('studio.templates.quick.header_layouts'))],
            'logo_size' => ['nullable', 'string', Rule::in((array) config('studio.templates.quick.logo_sizes'))],
            'accent' => ['nullable', 'string', Rule::in((array) config('studio.templates.quick.accents'))],
            'font' => ['nullable', 'string', Rule::in((array) config('studio.templates.quick.fonts'))],
            'numbering' => ['nullable', 'string', Rule::in((array) config('studio.templates.quick.numbering'))],
            'preset' => ['nullable', 'string', Rule::in((array) config('studio.templates.quick.presets'))],
            'receipt_stamp' => ['sometimes', 'boolean'],
            'scan_box' => ['sometimes', 'boolean'],
            'section_boxes' => ['sometimes', 'boolean'],
            'page_numbers' => ['sometimes', 'boolean'],
            'form_number' => ['sometimes', 'boolean'],
            'applicant_signature' => ['sometimes', 'boolean'],
            'gender_note' => ['sometimes', 'boolean'],
            // A header and footer taken from a file (`import/crop`), and the file's name.
            'header_image_asset_id' => ['nullable', 'string', 'uuid'],
            'footer_image_asset_id' => ['nullable', 'string', 'uuid'],
            'header_image_name' => ['nullable', 'string', 'max:200'],
            'footer_image_name' => ['nullable', 'string', 'max:200'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public static function fieldMessages(): array
    {
        $tooLong = trans('studio.template.text_too_long');

        return [
            'name_he.required' => trans('studio.template.name_required'),
            'name_he.max' => trans('studio.template.name_too_long'),
            'logo_asset_id.uuid' => trans('studio.template.logo_not_found'),
            'lines.max' => trans('studio.template.lines_too_many', ['count' => StudioTemplates::MAX_LINES]),
            'org_name_he.max' => $tooLong,
            'logo_alt_he.max' => $tooLong,
            'lines.*.max' => $tooLong,
            'footer_he.max' => $tooLong,
            'declaration_he.max' => $tooLong,
            'header_image_asset_id.uuid' => trans('studio.template.import.image_not_found'),
            'footer_image_asset_id.uuid' => trans('studio.template.import.image_not_found'),
            'header_image_name.max' => $tooLong,
            'footer_image_name.max' => $tooLong,
            'form_code_prefix.max' => trans('studio.template.prefix_too_long', ['max' => (int) config('studio.templates.quick.form_code_prefix_max', 12)]),
        ] + array_fill_keys(array_map(
            static fn (string $field) => $field . '.in',
            ['header_layout', 'logo_size', 'accent', 'font', 'numbering', 'preset'],
        ), trans('studio.template.option_invalid')) + array_fill_keys(array_map(
            static fn (string $field) => $field . '.boolean',
            ['receipt_stamp', 'scan_box', 'section_boxes', 'page_numbers', 'form_number', 'applicant_signature', 'gender_note'],
        ), trans('studio.template.option_invalid'));
    }

    /**
     * The fields sent, as sent: one left out stays as it is.
     *
     * @return array<string, mixed>
     */
    public function fields(): array
    {
        return array_intersect_key($this->all(), self::fieldRules() + ['name_he' => true]);
    }
}
