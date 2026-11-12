<?php

namespace App\Rules\PropertyValidators;

use App\Service\AI\Prompts\Form\FormFieldSchemas;
/**
 * Validates core property fields that are common to ALL property types.
 */
class CorePropertyValidator implements PropertyValidatorInterface
{
    /**
     * Valid values for enumerated fields
     */
    private const VALID_HELP_POSITIONS = ['below_input', 'above_input'];
    private const VALID_WIDTHS = ['full', '1/2', '1/3', '2/3', '3/4', '1/4'];
    private const VALID_ALIGNS = ['left', 'center', 'right', 'justify'];
    private const VALID_IMAGE_LAYOUTS = ['between', 'left-small', 'right-small', 'left-split', 'right-split', 'background'];

    public function validate(array $property, int $index, array $context): array
    {
        $errors = [];
        $position = $index + 1; // 1-based for user-friendly messages

        // Required fields
        if (!is_string($property['id'] ?? null) || $property['id'] === '') {
            $errors['id'] = trans('validation.property.id_required') . ' (' . trans('validation.property.position', ['position' => $position]) . ')';
        }

        if (!is_string($property['name'] ?? null) || $property['name'] === '') {
            $errors['name'] = trans('validation.property.name_required') . ' (' . trans('validation.property.position', ['position' => $position]) . ')';
        }

        $types = array_map(fn (array $entry) => FormFieldSchemas::typeForRef(basename($entry['$ref'])), FormFieldSchemas::propertyAnyOf());
        $types[] = PaymentPropertyValidator::TYPE;
        if (!is_string($property['type'] ?? null) || !in_array($property['type'], $types, true)) {
            $errors['type'] = trans('validation.property.type_required') . ' (' . trans('validation.property.position', ['position' => $position]) . ')';
        }

        // Boolean fields (nullable)
        $booleanFields = ['hidden', 'required', 'multiple', 'use_toggle_switch'];
        foreach ($booleanFields as $field) {
            if (isset($property[$field]) && $property[$field] !== null && !is_bool($property[$field])) {
                // Allow 0, 1, "0", "1" as boolean
                if (!in_array($property[$field], [0, 1, '0', '1', true, false], true)) {
                    $errors[$field] = trans('validation.property.boolean_field', ['field' => PropertyFieldLabel::for($field)]);
                }
            }
        }

        // Enum validations (only if value is set and not null)
        if (isset($property['help_position']) && $property['help_position'] !== null) {
            if (!in_array($property['help_position'], self::VALID_HELP_POSITIONS, true)) {
                $errors['help_position'] = trans('validation.property.enum_invalid', ['field' => PropertyFieldLabel::for('help_position'), 'values' => implode(', ', self::VALID_HELP_POSITIONS)]);
            }
        }

        if (isset($property['width']) && $property['width'] !== null) {
            if (!in_array($property['width'], self::VALID_WIDTHS, true)) {
                $errors['width'] = trans('validation.property.enum_invalid', ['field' => PropertyFieldLabel::for('width'), 'values' => implode(', ', self::VALID_WIDTHS)]);
            }
        }

        if (isset($property['align']) && $property['align'] !== null) {
            if (!in_array($property['align'], self::VALID_ALIGNS, true)) {
                $errors['align'] = trans('validation.property.enum_invalid', ['field' => PropertyFieldLabel::for('align'), 'values' => implode(', ', self::VALID_ALIGNS)]);
            }
        }

        // Image validation (nested object)
        if (isset($property['image']) && is_array($property['image'])) {
            $image = $property['image'];

            if (isset($image['url']) && $image['url'] !== null && !filter_var($image['url'], FILTER_VALIDATE_URL)) {
                $errors['image.url'] = trans('validation.property.image_url_invalid');
            }

            if (isset($image['alt']) && $image['alt'] !== null) {
                if (!is_string($image['alt']) || strlen($image['alt']) > 125) {
                    $errors['image.alt'] = trans('validation.property.image_alt_invalid');
                }
            }

            if (isset($image['layout']) && $image['layout'] !== null) {
                if (!in_array($image['layout'], self::VALID_IMAGE_LAYOUTS, true)) {
                    $errors['image.layout'] = trans('validation.property.enum_invalid', ['field' => PropertyFieldLabel::for('image.layout'), 'values' => implode(', ', self::VALID_IMAGE_LAYOUTS)]);
                }
            }

            // Focal point validation
            if (isset($image['focal_point']) && is_array($image['focal_point'])) {
                $focalPoint = $image['focal_point'];

                if (isset($focalPoint['x']) && $focalPoint['x'] !== null) {
                    if (!is_numeric($focalPoint['x']) || $focalPoint['x'] < 0 || $focalPoint['x'] > 100) {
                        $errors['image.focal_point.x'] = trans('validation.property.image_focal_point_invalid', ['axis' => 'X']);
                    }
                }

                if (isset($focalPoint['y']) && $focalPoint['y'] !== null) {
                    if (!is_numeric($focalPoint['y']) || $focalPoint['y'] < 0 || $focalPoint['y'] > 100) {
                        $errors['image.focal_point.y'] = trans('validation.property.image_focal_point_invalid', ['axis' => 'Y']);
                    }
                }
            }

            if (isset($image['brightness']) && $image['brightness'] !== null) {
                if (!is_int($image['brightness']) && !ctype_digit(strval($image['brightness'])) && !preg_match('/^-?\d+$/', strval($image['brightness']))) {
                    $errors['image.brightness'] = trans('validation.property.image_brightness_integer');
                } elseif ((int)$image['brightness'] < -100 || (int)$image['brightness'] > 100) {
                    $errors['image.brightness'] = trans('validation.property.image_brightness_range');
                }
            }
        }

        return $errors;
    }
}
