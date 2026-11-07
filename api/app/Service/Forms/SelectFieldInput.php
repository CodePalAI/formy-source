<?php

namespace App\Service\Forms;

final class SelectFieldInput
{
    /** Null means unrestricted creation; "other" contributes at most one answer. */
    public static function unlistedAnswerLimit(array $property, ?string $presentationStyle = null): ?int
    {
        $displayMode = $property['option_display_mode'] ?? 'text_only';
        if (! empty($property['allow_other']) && $displayMode !== 'image_only') {
            return 1;
        }

        $focusedSelector = $presentationStyle === null
            ? ! empty($property['use_focused_selector'])
            : $presentationStyle === 'focused' && ($property['use_focused_selector'] ?? null) !== false;
        $creation = ! empty($property['allow_creation'])
            && empty($property['without_dropdown'])
            && ! $focusedSelector
            && ! in_array($displayMode, ['image_only', 'text_and_image'], true);

        return $creation ? null : 0;
    }
}
