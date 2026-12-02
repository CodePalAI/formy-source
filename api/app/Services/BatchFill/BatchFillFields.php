<?php

namespace App\Services\BatchFill;

use App\Models\Forms\Form;
use App\Service\Forms\PrefillLinkValue;
use App\Service\Forms\RepeaterSchema;

/**
 * Which of a form's fields a batch fill can write, and how.
 *
 * A row can carry exactly what a personal prefill link can: the owner is
 * supplying an answer the respondent would otherwise have typed, and a link
 * is the product's existing contract for that. Everything else is either
 * produced by the form itself (a calculation, a generated or running number)
 * or must come from the respondent in person (a signature, an upload, a
 * payment, an SMS consent box), and the eligibility rules keep a form whose
 * required answers fall in that second group out of batch fill altogether.
 */
final class BatchFillFields
{
    /**
     * Whether a list column or a shared value may hold this field.
     *
     * A field shown only on the PDF is still the owner's to fill: the reason a
     * link cannot carry it is that the page never renders it, and a batch fill
     * renders no page. A masked "secret" text field and a date range stay out:
     * a roster is the wrong place for a secret, and a range does not fit in a
     * cell.
     *
     * @param  array<string, mixed>  $field
     */
    public static function isWritable(array $field): bool
    {
        if (!is_string($field['id'] ?? null) || $field['id'] === '') {
            return false;
        }

        $probe = $field;
        unset($probe['pdf_display_mode']);

        if (PrefillLinkValue::unsupported($probe)) {
            return false;
        }

        $type = $field['type'] ?? null;

        if ($type === 'text' && !empty($field['secret_input'])) {
            return false;
        }

        return !($type === 'date' && !empty($field['date_range']));
    }

    /**
     * Filled in by the form itself, never by a row: shown to the owner as
     * "automatic" rather than offered as a value.
     *
     * @param  array<string, mixed>  $field
     */
    public static function isAutomatic(array $field): bool
    {
        $type = $field['type'] ?? null;

        return $type === 'computed'
            || ($type === 'text' && (!empty($field['generates_uuid']) || !empty($field['generates_auto_increment_id'])));
    }

    /**
     * The field the form numbers its responses with, if it has one.
     *
     * @return array<string, mixed>|null
     */
    public static function runningNumberField(Form $form): ?array
    {
        foreach (self::topLevel($form) as $field) {
            if (($field['type'] ?? null) === 'text' && !empty($field['generates_auto_increment_id'])) {
                return $field;
            }
        }

        return null;
    }

    /**
     * Writable fields, in form order, keyed by id.
     *
     * @return array<string, array<string, mixed>>
     */
    public static function writable(Form $form): array
    {
        $fields = [];
        foreach (self::topLevel($form) as $field) {
            if (self::isWritable($field)) {
                $fields[$field['id']] = $field;
            }
        }

        return $fields;
    }

    /**
     * @return array<string, mixed>|null
     */
    public static function find(Form $form, string $id): ?array
    {
        foreach (self::topLevel($form) as $field) {
            if (($field['id'] ?? null) === $id) {
                return $field;
            }
        }

        return null;
    }

    /**
     * The form's fields, without layout blocks. Children of a repeatable group
     * are not listed: a group is one answer, and batch fill does not write it.
     *
     * @return array<int, array<string, mixed>>
     */
    public static function topLevel(Form $form): array
    {
        return array_values(array_filter(
            (array) ($form->properties ?? []),
            static fn ($field): bool => is_array($field)
                && is_string($field['type'] ?? null)
                && !str_starts_with($field['type'], 'nf-'),
        ));
    }

    /**
     * Every field of the form, group children included.
     *
     * @return array<int, array<string, mixed>>
     */
    public static function all(Form $form): array
    {
        $fields = [];
        foreach (self::topLevel($form) as $field) {
            $fields[] = $field;
            if (RepeaterSchema::isRepeater($field)) {
                foreach (RepeaterSchema::childFields($field) as $child) {
                    if (is_array($child)) {
                        $fields[] = $child;
                    }
                }
            }
        }

        return $fields;
    }
}
