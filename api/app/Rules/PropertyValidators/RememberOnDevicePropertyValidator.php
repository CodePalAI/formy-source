<?php

namespace App\Rules\PropertyValidators;

class RememberOnDevicePropertyValidator implements PropertyValidatorInterface
{
    public function validate(array $property, int $index, array $context): array
    {
        if (!array_key_exists('remember_on_device', $property)) {
            return [];
        }

        if (!is_bool($property['remember_on_device'])) {
            return [
                'remember_on_device' => trans('validation.form_properties.field_must_be_boolean', [
                    'field' => PropertyFieldLabel::for('remember_on_device'),
                ]),
            ];
        }

        if (!$property['remember_on_device']) {
            return [];
        }

        $eligible = in_array($property['type'] ?? null, ['text', 'email', 'phone_number', 'select'], true)
            && (($property['type'] ?? null) !== 'text' || empty($property['multi_lines']))
            && empty($property['secret_input'])
            && empty($property['generates_uuid'])
            && empty($property['generates_auto_increment_id'])
            && empty($property['hidden'])
            && empty($property['disabled'])
            && ($property['pdf_display_mode'] ?? null) !== 'pdf_only';

        return $eligible ? [] : [
            'remember_on_device' => trans('validation.property.remember_on_device_unsupported', [
                'name' => $property['name'] ?? trans('validation.property.unnamed_field'),
            ]),
        ];
    }
}
