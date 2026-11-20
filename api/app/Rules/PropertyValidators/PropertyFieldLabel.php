<?php

namespace App\Rules\PropertyValidators;

/**
 * Turns a property array key into the label the author sees in the editor.
 *
 * Property validation errors surface directly in the save-error modal, so a
 * message built from the raw key reads as "השדה formula הוא שדה חובה" — the
 * author has no way to know that `formula` is the box labelled "נוסחה". Every
 * key the validators can report is mapped in
 * `validation.form_property_labels`; anything unmapped falls back to the key
 * so a new option is never rendered as an empty string.
 */
class PropertyFieldLabel
{
    public static function for(string $key): string
    {
        $translationKey = 'validation.form_property_labels.' . $key;
        $label = trans($translationKey);

        return $label === $translationKey || !is_string($label) ? $key : $label;
    }
}
