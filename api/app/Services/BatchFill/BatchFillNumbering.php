<?php

namespace App\Services\BatchFill;

use App\Models\Forms\Form;
use App\Service\Forms\AutoNumber\AutoNumberFormat;
use App\Service\Forms\AutoNumber\AutoNumberSeries;

/**
 * The running numbers a run is expected to give its rows, for the
 * confirmation to state before anything is created.
 *
 * Expected, not reserved. Each response takes its number from the pipeline at
 * the moment it is written, exactly as a respondent's would, so a run never
 * numbers anything itself. The rows are written in list order, so the numbers
 * follow it, unless someone submits the form while the run is going, in which
 * case their response takes the next number in turn. The confirmation says so.
 *
 * Read the way the allocator reads them (FormAutoIncrementSequence): the next
 * number after the counter, stepping past any number a stored response already
 * holds, in the field's own format (AutoNumberFormat). Nothing is formatted or
 * counted a second way here.
 */
final class BatchFillNumbering
{
    /**
     * @return array{field_id: string, field_name: string, from: string, to: string, range: string, values: list<string>}|null
     */
    public static function expected(Form $form, int $count, string $locale = 'he'): ?array
    {
        $field = BatchFillFields::runningNumberField($form);
        if ($field === null || $count < 1 || !$form->hasFeature('generated_ids')) {
            return null;
        }

        $fresh = Form::query()->whereKey($form->id)->first(['id', 'auto_increment_sequence']);
        $candidate = (int) ($fresh?->auto_increment_sequence ?? 0) + 1;
        $series = AutoNumberSeries::fields($form->properties ?? []);
        $taken = $series === [] ? [] : AutoNumberSeries::union(AutoNumberSeries::takenByField($form, $series));

        $numbers = [];
        $limit = min($count, (int) config('batch_fill.max_run_rows', 500));
        for ($next = $candidate; count($numbers) < $limit; $next++) {
            $next = AutoNumberSeries::firstFree($taken, $next);
            $numbers[] = $next;
        }
        $first = $numbers[0];
        $last = $numbers[count($numbers) - 1];

        return [
            'field_id' => (string) $field['id'],
            'field_name' => (string) ($field['name'] ?? ''),
            'from' => self::format($field, $first),
            'to' => self::format($field, $last),
            'range' => AutoNumberFormat::range(
                AutoNumberFormat::normalizePrefix($field['auto_increment_prefix'] ?? null),
                AutoNumberFormat::normalizeMinDigits($field['auto_increment_min_digits'] ?? null),
                $first,
                $last,
                $locale,
            ),
            'values' => array_map(fn (int $number) => self::format($field, $number), $numbers),
        ];
    }

    /**
     * One number as the pipeline will store it on this field.
     *
     * @param  array<string, mixed>  $field
     */
    public static function format(array $field, int $number): string
    {
        return AutoNumberFormat::forField($field, $number);
    }
}
