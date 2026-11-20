<?php

namespace App\Service\Forms\AutoNumber;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;

/**
 * One form's running-number series: the fields that share its counter, the
 * numbers already taken under their current formats, and the next free one.
 *
 * Every auto-number field of a form draws from the same counter, so one
 * response gets one number and each field writes it in its own format. A
 * number is free only when none of those formatted values is stored on any
 * response yet; that holds whatever happened before, including a counter the
 * owner lowered to start a new series and values typed into the field before
 * it numbered anything.
 */
final class AutoNumberSeries
{
    /**
     * Live text fields that number responses, with their formats.
     *
     * @param  array<int, mixed>  $properties
     * @return list<array{id:string, name:string, prefix:?string, min_digits:?int}>
     */
    public static function fields(array $properties): array
    {
        $fields = [];
        foreach ($properties as $property) {
            if (!is_array($property)
                || ($property['type'] ?? null) !== 'text'
                || empty($property['generates_auto_increment_id'])
                || !self::isSafeFieldId($property['id'] ?? null)) {
                continue;
            }
            $fields[] = [
                'id' => $property['id'],
                'name' => is_string($property['name'] ?? null) ? $property['name'] : '',
                'prefix' => AutoNumberFormat::normalizePrefix($property['auto_increment_prefix'] ?? null),
                'min_digits' => AutoNumberFormat::normalizeMinDigits($property['auto_increment_min_digits'] ?? null),
            ];
        }

        return $fields;
    }

    /**
     * Identifies the formats the series is numbering in: it changes when a
     * field joins or leaves the series, or when a prefix or padding changes.
     *
     * @param  list<array{id:string, prefix:?string, min_digits:?int}>  $fields
     */
    public static function fingerprint(array $fields): string
    {
        $formats = array_map(fn (array $field) => [$field['id'], $field['prefix'], $field['min_digits']], $fields);
        usort($formats, fn (array $a, array $b) => strcmp($a[0], $b[0]));

        return sha1(json_encode($formats));
    }

    /**
     * For each field, the numbers whose formatted value a stored response
     * already holds in it.
     *
     * One query per field, narrowed by the prefix where there is one; the exact
     * match is decided here, so a looser database comparison only reads a few
     * more rows.
     *
     * @param  list<array{id:string, prefix:?string, min_digits:?int}>  $fields
     * @return array<string, array<int, true>>
     */
    public static function takenByField(Form $form, array $fields): array
    {
        $taken = [];
        foreach ($fields as $field) {
            $taken[$field['id']] = [];
            $column = 'data->' . $field['id'];
            $query = FormSubmission::query()->toBase()->where('form_id', $form->id);
            if ($field['prefix'] !== null) {
                $query->where($column, 'like', $field['prefix'] . '%');
            } else {
                $query->whereNotNull($column);
            }
            foreach ($query->select($column . ' as value')->cursor() as $row) {
                if (!is_scalar($row->value) || is_bool($row->value)) {
                    continue;
                }
                $number = AutoNumberFormat::parse($field['prefix'], $field['min_digits'], (string) $row->value);
                if ($number !== null) {
                    $taken[$field['id']][$number] = true;
                }
            }
        }

        return $taken;
    }

    /**
     * @param  array<string, array<int, true>>  $takenByField
     * @return array<int, true>
     */
    public static function union(array $takenByField): array
    {
        $union = [];
        foreach ($takenByField as $numbers) {
            $union += $numbers;
        }

        return $union;
    }

    /**
     * The smallest number at or after $from that no response holds. Bounded by
     * the count of taken numbers: the loop only advances while each step is
     * taken.
     *
     * @param  array<int, true>  $taken
     */
    public static function firstFree(array $taken, int $from): int
    {
        $number = max(1, $from);
        while (isset($taken[$number])) {
            $number++;
        }

        return $number;
    }

    /**
     * One past the highest taken number: every number from here on is free.
     *
     * @param  array<int, true>  $taken
     */
    public static function freeFrom(array $taken): int
    {
        return $taken === [] ? 1 : max(array_keys($taken)) + 1;
    }

    /**
     * The number a response asking for $candidate receives, and the guard that
     * lets later allocations skip the scan.
     *
     * The guard records, for one set of formats, a number from which every
     * number is known to be free. Only the allocator writes these values and it
     * only ever moves forward, so while the formats stay the same and the
     * candidate is past that point no response can already hold it. A format
     * change, a counter moved back below the point, or no guard at all costs
     * one scan.
     *
     * @param  list<array{id:string, prefix:?string, min_digits:?int}>  $fields
     * @param  array<string, mixed>|null  $state
     * @return array{0:int, 1:array{fp:string, free_from:int}}
     */
    public static function resolveNext(Form $form, array $fields, int $candidate, ?array $state): array
    {
        $fingerprint = self::fingerprint($fields);
        if (is_array($state)
            && ($state['fp'] ?? null) === $fingerprint
            && is_int($state['free_from'] ?? null)
            && $candidate >= $state['free_from']) {
            return [$candidate, ['fp' => $fingerprint, 'free_from' => $state['free_from']]];
        }

        $taken = self::union(self::takenByField($form, $fields));

        return [self::firstFree($taken, $candidate), ['fp' => $fingerprint, 'free_from' => self::freeFrom($taken)]];
    }

    public static function isSafeFieldId(mixed $fieldId): bool
    {
        return is_string($fieldId) && preg_match('/^[a-zA-Z0-9_-]{1,100}$/', $fieldId) === 1;
    }
}
