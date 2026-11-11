<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Service\Integrations\Sms\SmsIntegrationSettings;

/**
 * Reduces a caller-supplied map of answers to the ones this form can actually
 * hold.
 *
 * Prefilled values reach a form from places nobody controls: a column header in
 * an uploaded spreadsheet, a field mapping in an automation tool, a hand-built
 * query string. A key that names no field is therefore ordinary rather than
 * exceptional, and writing one into a submission produces an answer to a
 * question that does not exist — invisible in every view, removable by nothing.
 *
 * Shared so the bulk sender and the external API agree on what a safe prefill
 * is. Two copies of this rule would drift, and the direction they drift in is
 * one of them accepting something the other rejects.
 */
class FormPrefillSanitizer
{
    /**
     * @param  array<string,mixed>  $prefill
     * @return array<string,mixed>
     */
    public static function clean(Form $form, array $prefill): array
    {
        if ($prefill === []) {
            return [];
        }

        return self::cleanWith(self::fieldsById($form), $prefill);
    }

    /**
     * The same rule as `clean()`, against fields the caller already indexed.
     *
     * A batch cleans one map per row, and re-reading the form's fields for
     * each of five thousand rows is the difference between a check that
     * answers before the owner looks away and one that does not.
     *
     * @param  array<string, array<string, mixed>>  $known  As `fieldsById()` returns it.
     * @param  array<string,mixed>  $prefill
     * @return array<string,mixed>
     */
    public static function cleanWith(array $known, array $prefill): array
    {
        if ($prefill === []) {
            return [];
        }

        $clean = [];
        foreach ($prefill as $fieldId => $value) {
            if (! is_string($fieldId) || ! isset($known[$fieldId])) {
                continue;
            }
            // A running number is the form's own record of the response: the
            // series issues it when the response completes, and a value carried
            // in here is one it never issued and could issue again.
            if (($known[$fieldId]['type'] ?? null) === 'text' && ! empty($known[$fieldId]['generates_auto_increment_id'])) {
                continue;
            }

            if (self::isUsableFor($known[$fieldId], $value)) {
                $clean[$fieldId] = $value;
            }
        }

        return $clean;
    }

    /**
     * Whether a value can be carried onto a document for this specific field.
     *
     * The scalar rule below is deliberately blunt, and it is right for every
     * field that stores one answer. A repeatable group does not: its answer is
     * an ordered list of objects, which the blunt rule reads as "nested, throw
     * it away". A caller prefilling three budget lines would get a `201` and a
     * document with no allocations on it.
     *
     * So the exception is granted by field type, not by shape. Any *other*
     * field receiving a list of objects is still refused, because for those
     * the nesting really is a mapping mistake.
     */
    public static function isUsableFor(array $property, mixed $value): bool
    {
        if (SmsIntegrationSettings::isConsentField($property)) {
            return in_array($value, [null, false, 0, '0', '', 'false'], true);
        }

        if (RepeaterSchema::isRepeater($property)) {
            return self::isUsableGroupValue($value);
        }

        return self::isUsableValue($value);
    }

    /**
     * A prefilled group: a list of entries, each a flat map of scalars.
     *
     * Deliberately structural only. Whether a cell names a real child field,
     * whether there are too many entries, whether the amounts add up - all of
     * that belongs to answer validation, which runs on submission with the
     * form definition in hand and can say something useful when it fails.
     * Repeating those checks here would put a second, weaker copy of the rules
     * in a place that can only respond by silently dropping the value.
     */
    private static function isUsableGroupValue(mixed $value): bool
    {
        if ($value === null) {
            return true;
        }

        if (! is_array($value) || ! array_is_list($value)) {
            return false;
        }

        if (count($value) > RepeaterSchema::ENTRIES_CEILING) {
            return false;
        }

        foreach ($value as $entry) {
            if (! is_array($entry) || array_is_list($entry)) {
                return false;
            }

            foreach ($entry as $key => $cell) {
                if (! is_string($key) || ! (is_scalar($cell) || $cell === null)) {
                    return false;
                }
            }
        }

        return true;
    }

    /**
     * Whether a value can be carried onto a document as it stands.
     *
     * Scalars and flat lists only. `array_is_list` is the point: an associative
     * array of scalars passes a plain `is_scalar` filter, and `matrix` fields
     * store exactly that shape (row => column), so without this check a
     * prefilled matrix would be silently reshaped into a positional list and
     * render as nonsense on the document.
     */
    public static function isUsableValue(mixed $value): bool
    {
        if (is_scalar($value) || $value === null) {
            return true;
        }

        return is_array($value)
            && array_is_list($value)
            && $value === array_filter($value, 'is_scalar');
    }

    /**
     * Keys whose value this sanitizer would drop on the floor.
     *
     * The same promise `unknownKeys()` makes, for the other half of the pair. A
     * caller who sends a known field id with an unusable value would otherwise
     * get a `201` for a document that goes out with that field blank — and a
     * CRM mapping a currency object into a price field finds out when a hundred
     * signed contracts come back without a price on them.
     *
     * @param  array<string,mixed>  $prefill
     * @return list<string>
     */
    public static function unusableKeys(Form $form, array $prefill): array
    {
        $known = self::fieldsById($form);

        $bad = [];
        foreach ($prefill as $fieldId => $value) {
            if (is_string($fieldId) && isset($known[$fieldId]) && ! self::isUsableFor($known[$fieldId], $value)) {
                $bad[] = $fieldId;
            }
        }

        return $bad;
    }

    /**
     * The form's fields, keyed by id.
     *
     * @return array<string, array<string, mixed>>
     */
    public static function fieldsById(Form $form): array
    {
        $known = [];
        foreach ((array) ($form->properties ?? []) as $property) {
            if (is_array($property) && filled($property['id'] ?? null)) {
                $known[(string) $property['id']] = $property;
            }
        }

        return $known;
    }

    /**
     * The keys a caller is allowed to send.
     *
     * @return array<string,true>
     */
    public static function fieldIds(Form $form): array
    {
        return array_map(fn () => true, self::fieldsById($form));
    }

    /**
     * Keys the caller sent that name nothing on this form.
     *
     * Returned rather than silently dropped so an API caller learns their
     * mapping is wrong at the moment they call, instead of discovering it when
     * a signed contract comes back with an empty package name.
     *
     * @param  array<string,mixed>  $prefill
     * @return list<string>
     */
    public static function unknownKeys(Form $form, array $prefill): array
    {
        $known = self::fieldIds($form);

        return array_values(array_filter(
            array_map('strval', array_keys($prefill)),
            fn (string $key) => ! isset($known[$key]),
        ));
    }
}
