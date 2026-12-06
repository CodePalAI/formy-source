<?php

use App\Service\Forms\FormSubmissionFormatter;

/**
 * Formy is an Israeli product: a date is day-month-year, everywhere, for
 * everyone. The form editor briefly offered an American `MM-dd-yyyy` order, so
 * forms authored then still carry that value on their date fields. It is
 * deliberately ignored rather than migrated — rewriting stored field
 * definitions would churn every affected form for a key nothing reads any
 * more.
 *
 * Mirrors the client guard in `client/test/unit/israeli-date-format.test.ts`.
 */
function israeliDateForm($test, array $fields)
{
    $user = $test->actingAsUser();
    $workspace = $test->createUserWorkspace($user);

    return $test->createForm($user, $workspace, [
        'properties' => array_map(
            fn ($id, $overrides) => array_merge([
                'id' => $id,
                'name' => $id,
                'type' => 'date',
            ], $overrides),
            array_keys($fields),
            $fields,
        ),
    ]);
}

function israeliDateValues($form, array $answers): array
{
    $formatted = (new FormSubmissionFormatter($form, $answers))
        ->outputStringsOnly()
        ->getFieldsWithValue();

    return collect($formatted)->pluck('value', 'id')->all();
}

it('prints day-month-year even when the field carries the legacy American format', function () {
    $form = israeliDateForm($this, [
        'legacy' => ['date_format' => 'MM-dd-yyyy'],
        'current' => ['date_format' => 'dd/MM/yyyy'],
        'unset' => [],
    ]);

    $values = israeliDateValues($form, [
        'legacy' => '2026-08-06T09:00:00+03:00',
        'current' => '2026-08-06T09:00:00+03:00',
        'unset' => '2026-08-06T09:00:00+03:00',
    ]);

    // The 6th of August, not the 8th of June.
    expect($values['legacy'])->toBe('06/08/2026')
        ->and($values['current'])->toBe('06/08/2026')
        ->and($values['unset'])->toBe('06/08/2026');
});

it('prints both ends of a range day-month-year', function () {
    $form = israeliDateForm($this, [
        'trip' => ['date_format' => 'MM-dd-yyyy', 'date_range' => true],
    ]);

    $values = israeliDateValues($form, [
        'trip' => ['2026-08-06T09:00:00+03:00', '2026-09-07T09:00:00+03:00'],
    ]);

    expect($values['trip'])->toBe('06/08/2026 - 07/09/2026');
});

it('appends the clock to a timed date without disturbing the order', function () {
    $form = israeliDateForm($this, [
        'appointment' => ['date_format' => 'MM-dd-yyyy', 'with_time' => true, 'time_format' => '24'],
    ]);

    $values = israeliDateValues($form, ['appointment' => '2026-08-06T14:30:00+03:00']);

    expect($values['appointment'])->toBe('06/08/2026 14:30');
});

/**
 * A date field is not a guarantee that a date is stored in it: a field switched
 * from text to date keeps the answers it already had, and an API submission
 * sends whatever it sends. This formatter sits under every notification email,
 * every integration and every export, so an exception here did not spoil one
 * line of a message — it took the whole delivery with it.
 */
it('does not take a delivery down over one unreadable date', function () {
    $form = israeliDateForm($this, ['moved_from_text' => []]);

    $values = israeliDateValues($form, ['moved_from_text' => 'לא תאריך']);

    expect($values['moved_from_text'])->toBe('לא תאריך');
});

it('survives an unreadable date on a field that also shows a time', function () {
    $form = israeliDateForm($this, ['with_time' => ['with_time' => true]]);

    $values = israeliDateValues($form, ['with_time' => 'שולחן']);

    expect($values['with_time'])->toBe('שולחן');
});

it('still renders a real date exactly as it always did', function () {
    $form = israeliDateForm($this, [
        'plain' => [],
        'timed' => ['with_time' => true],
    ]);

    $values = israeliDateValues($form, [
        'plain' => '2026-07-12',
        'timed' => '2026-07-12 14:30',
    ]);

    expect($values['plain'])->toContain('12/07/2026');
    expect($values['timed'])->toContain('12/07/2026 14:30');
});
