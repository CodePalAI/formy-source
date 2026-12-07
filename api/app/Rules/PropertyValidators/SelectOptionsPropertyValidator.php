<?php

namespace App\Rules\PropertyValidators;

/**
 * Validates select and multi-select options including image support.
 * Ensures options have required fields and validates images based on display mode.
 */
class SelectOptionsPropertyValidator implements PropertyValidatorInterface
{
    /**
     * Valid option display modes.
     */
    private const OPTION_DISPLAY_MODES = ['text_only', 'text_and_image', 'image_only'];

    /**
     * Valid option image sizes.
     */
    private const OPTION_IMAGE_SIZES = ['sm', 'md', 'lg'];

    /**
     * Display modes that require images.
     */
    private const IMAGE_REQUIRED_MODES = ['text_and_image', 'image_only'];

    public function validate(array $property, int $index, array $context): array
    {
        $errors = [];
        $type = $property['type'] ?? null;

        // Only validate select and multi_select types
        if (!in_array($type, ['select', 'multi_select'])) {
            return $errors;
        }

        // Validate option_display_mode
        $optionDisplayMode = $property['option_display_mode'] ?? 'text_only';
        if (!in_array($optionDisplayMode, self::OPTION_DISPLAY_MODES)) {
            $errors['option_display_mode'] = trans('validation.property.option_display_mode_invalid', [
                'values' => implode(', ', self::OPTION_DISPLAY_MODES),
            ]);
        }

        // Validate option_image_size (only when images are enabled)
        if (isset($property['option_image_size'])) {
            if (!in_array($property['option_image_size'], self::OPTION_IMAGE_SIZES)) {
                $errors['option_image_size'] = trans('validation.property.option_image_size_invalid', [
                    'values' => implode(', ', self::OPTION_IMAGE_SIZES),
                ]);
            }
        }

        // Validate options array
        $options = $property[$type]['options'] ?? null;

        if ($options === null) {
            // Options not set - might be using legacy format, skip validation
            return $errors;
        }

        if (!is_array($options)) {
            $errors["{$type}.options"] = trans('validation.property.options_array');
            return $errors;
        }

        if (count($options) < 1) {
            $errors["{$type}.options"] = trans('validation.property.options_at_least_one');
            return $errors;
        }

        $requiresImage = in_array($optionDisplayMode, self::IMAGE_REQUIRED_MODES);

        // Validate each option
        $seenIds = [];
        foreach ($options as $optionIndex => $option) {
            $id = is_array($option) ? ($option['id'] ?? null) : null;
            if (is_scalar($id)) {
                if (isset($seenIds[(string) $id])) {
                    $errors["{$type}.options.{$optionIndex}.id"] = trans('validation.form_properties.duplicate_id', ['name' => $property['name'] ?? '']);
                }
                $seenIds[(string) $id] = true;
            }
            $optionErrors = $this->validateOption($option, $optionIndex, $type, $requiresImage);
            foreach ($optionErrors as $field => $message) {
                $errors["{$type}.options.{$optionIndex}.{$field}"] = $message;
            }
        }

        return $errors;
    }

    /**
     * Validate a single option.
     */
    private function validateOption(mixed $option, int $optionIndex, string $type, bool $requiresImage): array
    {
        $errors = [];

        if (!is_array($option)) {
            $errors[''] = trans('validation.property.option_array');
            return $errors;
        }

        // `empty()` treats the string "0" as blank, so a perfectly ordinary
        // option - "how many children?" answered 0 - was rejected as missing.
        $name = $option['name'] ?? null;
        if (!is_scalar($name) || trim((string) $name) === '') {
            $errors['name'] = trans('validation.property.option_name_required');
        }

        // Validate option id (always required)
        $id = $option['id'] ?? null;
        if (!is_scalar($id) || trim((string) $id) === '') {
            $errors['id'] = trans('validation.property.option_id_required');
        }

        // Validate option image based on display mode
        $image = $option['image'] ?? null;

        // Image is required for text_and_image and image_only modes
        if ($requiresImage && empty($image)) {
            $errors['image'] = trans('validation.property.option_image_required');
        }

        // If image is provided, validate it's a valid URL
        if (!empty($image) && !filter_var($image, FILTER_VALIDATE_URL)) {
            $errors['image'] = trans('validation.property.option_image_url');
        }

        // A score is optional and reads as zero when absent, but a non-numeric
        // one is always an author mistake: it would silently score the answer 0
        // and quietly skew every total the form produces.
        $score = $option['score'] ?? null;
        if ($score !== null && $score !== '' && !is_numeric($score)) {
            $errors['score'] = trans('validation.property.option_score_numeric');
        }

        return $errors;
    }
}
