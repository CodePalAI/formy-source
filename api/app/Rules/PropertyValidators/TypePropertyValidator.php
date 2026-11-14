<?php

namespace App\Rules\PropertyValidators;

use App\Service\Forms\AutoNumber\AutoNumberFormat;

/**
 * Validates type-specific property fields based on the property type.
 * Only validates fields that are relevant to each specific type.
 */
class TypePropertyValidator implements PropertyValidatorInterface
{
    /**
     * Type-specific validation rules.
     * Key = property type, Value = array of field => validation config
     */
    private const TYPE_RULES = [
        // Text field rules
        'text' => [
            'multi_lines' => ['type' => 'boolean'],
            'max_char_limit' => ['type' => 'integer', 'min' => 1],
            'show_char_limit' => ['type' => 'boolean'],
            'secret_input' => ['type' => 'boolean'],
            'input_mask' => ['type' => 'string', 'min' => 1, 'max' => 255, 'pattern' => '/^[9a*().\s\-?]*$/'],
            'slot_char' => ['type' => 'string', 'min' => 1, 'max' => 1],
            'generates_uuid' => ['type' => 'boolean'],
            'generates_auto_increment_id' => ['type' => 'boolean'],
            'auto_increment_prefix' => ['type' => 'string', 'max' => AutoNumberFormat::PREFIX_MAX_LENGTH, 'pattern' => AutoNumberFormat::PREFIX_PATTERN],
            'auto_increment_min_digits' => ['type' => 'integer', 'min' => 1, 'max' => AutoNumberFormat::MIN_DIGITS_MAX],
        ],

        // Date field rules
        'date' => [
            'with_time' => ['type' => 'boolean'],
            'time_only' => ['type' => 'boolean'],
            'date_range' => ['type' => 'boolean'],
            'prefill_today' => ['type' => 'boolean'],
            'disable_past_dates' => ['type' => 'boolean'],
            'disable_future_dates' => ['type' => 'boolean'],
        ],

        // Select / Multi-select field rules
        'select' => [
            'allow_creation' => ['type' => 'boolean'],
            'allow_other' => ['type' => 'boolean'],
            'other_label' => ['type' => 'nullable'],
            'other_placeholder' => ['type' => 'nullable'],
            'suggest_past_answers' => ['type' => 'boolean'],
            'without_dropdown' => ['type' => 'boolean'],
            'min_selection' => ['type' => 'integer', 'min' => 0],
            'max_selection' => ['type' => 'integer', 'min' => 1],
            'option_scores_enabled' => ['type' => 'boolean'],
        ],
        'multi_select' => [
            'allow_creation' => ['type' => 'boolean'],
            'allow_other' => ['type' => 'boolean'],
            'other_label' => ['type' => 'nullable'],
            'other_placeholder' => ['type' => 'nullable'],
            'suggest_past_answers' => ['type' => 'boolean'],
            'without_dropdown' => ['type' => 'boolean'],
            'min_selection' => ['type' => 'integer', 'min' => 0],
            'max_selection' => ['type' => 'integer', 'min' => 1],
            'option_scores_enabled' => ['type' => 'boolean'],
        ],

        // File upload rules
        'files' => [
            'max_file_size' => ['type' => 'numeric', 'min' => 1],
            'allowed_file_types' => ['type' => 'nullable'],
        ],

        // Checkbox rules
        'checkbox' => [
            'use_toggle_switch' => ['type' => 'boolean'],
        ],

        // Number field rules
        'number' => [
            'min_value' => ['type' => 'numeric'],
            'max_value' => ['type' => 'numeric'],
        ],

        // Scale / slider rules. The endpoint captions are what turn a bare
        // 1-5 row into a Likert or NPS question.
        'scale' => [
            'min_label' => ['type' => 'string', 'max' => 30],
            'max_label' => ['type' => 'string', 'max' => 30],
        ],
        'slider' => [
            'min_label' => ['type' => 'string', 'max' => 30],
            'max_label' => ['type' => 'string', 'max' => 30],
        ],

        // Computed field rules
        'computed' => [
            // A freshly added computed field has no formula yet, and time-difference
            // mode builds the formula from from_field/to_field. An empty formula is a
            // valid "not configured yet" state - the resolver skips it at runtime.
            'formula' => ['type' => 'string', 'max' => 1024],
            'mode' => ['type' => 'string', 'in' => ['number', 'time_difference', 'date_part']],
            'from_field' => ['type' => 'string', 'max' => 64],
            'to_field' => ['type' => 'string', 'max' => 64],
            'date_field' => ['type' => 'string', 'max' => 64],
            'date_part' => ['type' => 'string', 'in' => ['month', 'year', 'day']],
            'output_format' => ['type' => 'string', 'in' => ['hours_minutes', 'days_hours', 'clock', 'minutes', 'decimal_hours']],
            'duration_style' => ['type' => 'string', 'in' => ['long', 'short']],
            'hide_zero_units' => ['type' => 'boolean'],
            'negative_behavior' => ['type' => 'string', 'in' => ['text', 'show', 'hide', 'overnight']],
            'negative_text' => ['type' => 'string', 'max' => 255],
            'empty_text' => ['type' => 'string', 'max' => 255],
            'display_template' => ['type' => 'string', 'max' => 255],
            'display_style' => ['type' => 'string', 'in' => ['input', 'text']],
        ],
    ];

    /**
     * Fields that can appear on any input type (not layout blocks)
     */
    private const COMMON_INPUT_RULES = [
        'generates_uuid' => ['type' => 'boolean'],
        'generates_auto_increment_id' => ['type' => 'boolean'],
    ];

    public function validate(array $property, int $index, array $context): array
    {
        $errors = [];
        $type = $property['type'] ?? null;

        if (!$type) {
            return $errors; // Type validation handled by CorePropertyValidator
        }

        // Skip layout blocks (nf-*) - they have no type-specific rules
        if (str_starts_with($type, 'nf-')) {
            return $errors;
        }

        // Get rules for this type
        $typeRules = self::TYPE_RULES[$type] ?? [];

        // Add common input rules for non-layout blocks
        $allRules = array_merge($typeRules, self::COMMON_INPUT_RULES);

        foreach ($allRules as $field => $config) {
            $isPresent = array_key_exists($field, $property) && $property[$field] !== null;
            if (!$isPresent) {
                if (!empty($config['required'])) {
                    $label = PropertyFieldLabel::for($field);
                    $errors[$field] = trans('validation.form_properties.field_required', ['field' => $label]);
                }
                continue;
            }

            $value = $property[$field];
            $fieldError = $this->validateField($field, $value, $config);

            if ($fieldError !== null) {
                $errors[$field] = $fieldError;
            }
        }

        return $errors;
    }

    /**
     * Validate a single field against its configuration.
     */
    private function validateField(string $field, mixed $value, array $config): ?string
    {
        $type = $config['type'] ?? null;
        // Messages go straight into the author-facing save-error modal, so
        // they name the control as it is labelled in the editor, not the
        // property key.
        $label = PropertyFieldLabel::for($field);

        switch ($type) {
            case 'boolean':
                if (!$this->isBoolean($value)) {
                    return trans('validation.form_properties.field_must_be_boolean', ['field' => $label]);
                }
                break;

            case 'integer':
                if (!$this->isInteger($value)) {
                    return trans('validation.form_properties.field_must_be_integer', ['field' => $label]);
                }
                if (isset($config['min']) && (int)$value < $config['min']) {
                    return trans('validation.form_properties.field_min', ['field' => $label, 'min' => $config['min']]);
                }
                if (isset($config['max']) && (int)$value > $config['max']) {
                    return trans('validation.form_properties.field_max', ['field' => $label, 'max' => $config['max']]);
                }
                break;

            case 'numeric':
                if (!is_numeric($value)) {
                    return trans('validation.form_properties.field_must_be_number', ['field' => $label]);
                }
                if (isset($config['min']) && (float)$value < $config['min']) {
                    return trans('validation.form_properties.field_min', ['field' => $label, 'min' => $config['min']]);
                }
                if (isset($config['max']) && (float)$value > $config['max']) {
                    return trans('validation.form_properties.field_max', ['field' => $label, 'max' => $config['max']]);
                }
                break;

            case 'nullable':
                // No validation needed - field can be anything
                break;

            case 'string':
                if (!is_string($value)) {
                    return trans('validation.form_properties.field_must_be_string', ['field' => $label]);
                }
                if (isset($config['min']) && mb_strlen($value) < $config['min']) {
                    return trans('validation.form_properties.field_min_chars', ['field' => $label, 'min' => $config['min']]);
                }
                if (isset($config['max']) && mb_strlen($value) > $config['max']) {
                    return trans('validation.form_properties.field_max_chars', ['field' => $label, 'max' => $config['max']]);
                }
                if (isset($config['pattern']) && ! preg_match($config['pattern'], $value)) {
                    return trans('validation.form_properties.field_invalid_format', ['field' => $label]);
                }
                if (isset($config['in']) && ! in_array($value, $config['in'], true)) {
                    return trans('validation.form_properties.field_invalid_format', ['field' => $label]);
                }
                break;
        }

        return null;
    }

    /**
     * Check if a value is boolean or can be interpreted as boolean.
     */
    private function isBoolean(mixed $value): bool
    {
        return is_bool($value) || in_array($value, [0, 1, '0', '1'], true);
    }

    /**
     * Check if a value is an integer or can be interpreted as integer.
     */
    private function isInteger(mixed $value): bool
    {
        if (is_int($value)) {
            return true;
        }
        if (is_string($value) && preg_match('/^-?\d+$/', $value)) {
            return true;
        }
        return false;
    }
}
