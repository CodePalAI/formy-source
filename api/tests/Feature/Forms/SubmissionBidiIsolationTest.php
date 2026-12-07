<?php

use App\Service\Forms\BidiIsolate;
use App\Service\Forms\FormSubmissionFormatter;

/**
 * Formy renders submission notifications right-to-left (the mail layout sets
 * `dir="rtl"` for Hebrew, and FormEmailNotification pins the locale to `he`).
 *
 * `DD/MM/YYYY HH:mm` is two numeric runs joined by a neutral space, and a date
 * range is two dates joined by a neutral " - ". Under an RTL base direction the
 * Unicode Bidi Algorithm reorders those runs, so the time prints before the date
 * and a range prints end-first. The formatter isolates such values — but only
 * when the consumer asks, because exports, spreadsheets and webhook payloads are
 * data and must never carry control characters.
 */
function bidiForm($test, array $overrides = [])
{
    $user = $test->actingAsUser();
    $workspace = $test->createUserWorkspace($user);

    return $test->createForm($user, $workspace, [
        'properties' => [
            array_merge([
                'id' => 'appointment',
                'name' => 'Appointment',
                'type' => 'date',
                'date_format' => 'dd/MM/yyyy',
            ], $overrides),
        ],
    ]);
}

function bidiPlainValueForm($test, string $type)
{
    $user = $test->actingAsUser();
    $workspace = $test->createUserWorkspace($user);

    return $test->createForm($user, $workspace, [
        'properties' => [[
            'id' => 'answer',
            'name' => 'תשובה',
            'type' => $type,
        ]],
    ]);
}

it('isolates a date carrying a time when the consumer asks for display output', function () {
    $form = bidiForm($this, ['with_time' => true, 'time_format' => '24']);

    $formatted = (new FormSubmissionFormatter($form, ['appointment' => '2026-08-06T00:05:00+00:00']))
        ->outputStringsOnly()
        ->isolateRtlUnsafeValues()
        ->getFieldsWithValue();

    $value = $formatted[0]['value'];

    expect($value)->toStartWith(BidiIsolate::LRI)
        ->and($value)->toEndWith(BidiIsolate::PDI)
        ->and(BidiIsolate::strip($value))->toContain('06/08/2026');
});

it('leaves values untouched for exports and webhooks', function () {
    $form = bidiForm($this, ['with_time' => true, 'time_format' => '24']);

    $formatted = (new FormSubmissionFormatter($form, ['appointment' => '2026-08-06T00:05:00+00:00']))
        ->outputStringsOnly()
        ->getFieldsWithValue();

    expect($formatted[0]['value'])->not->toContain(BidiIsolate::LRI)
        ->and($formatted[0]['value'])->not->toContain(BidiIsolate::PDI);
});

it('isolates each endpoint of a date range rather than the pair', function () {
    $form = bidiForm($this, ['date_range' => true]);

    $formatted = (new FormSubmissionFormatter($form, [
        'appointment' => ['2026-08-06T00:00:00+00:00', '2026-08-10T00:00:00+00:00'],
    ]))
        ->outputStringsOnly()
        ->isolateRtlUnsafeValues()
        ->getFieldsWithValue();

    $value = $formatted[0]['value'];

    // Isolating the endpoints separately keeps each date internally
    // left-to-right while leaving the phrase itself to the RTL context, so a
    // Hebrew reader still meets the start date first.
    expect($value)->toBe(
        BidiIsolate::ltr('06/08/2026') . ' - ' . BidiIsolate::ltr('10/08/2026')
    );
});

it('strips isolates back to the bare value', function () {
    expect(BidiIsolate::strip(BidiIsolate::ltr('06/08/2026 00:05')))->toBe('06/08/2026 00:05')
        ->and(BidiIsolate::ltr(''))->toBe('')
        ->and(BidiIsolate::ltr(null))->toBe('');
});

it('isolates a Latin answer inside a Hebrew display surface', function () {
    $form = bidiPlainValueForm($this, 'text');

    $formatted = (new FormSubmissionFormatter($form, ['answer' => 'Invoice ABC-123']))
        ->outputStringsOnly()
        ->isolateRtlUnsafeValues()
        ->getFieldsWithValue();

    expect($formatted[0]['value'])
        ->toBe(BidiIsolate::ltr('Invoice ABC-123'));
});

it('isolates digit-only and punctuated phone values', function () {
    $form = bidiPlainValueForm($this, 'phone_number');

    $formatted = (new FormSubmissionFormatter($form, ['answer' => '+972-50-123-4567']))
        ->outputStringsOnly()
        ->isolateRtlUnsafeValues()
        ->getFieldsWithValue();

    expect($formatted[0]['value'])
        ->toBe(BidiIsolate::ltr('+972-50-123-4567'));
});

it('does not force a Hebrew answer into an LTR isolate', function () {
    $form = bidiPlainValueForm($this, 'text');

    $formatted = (new FormSubmissionFormatter($form, ['answer' => 'שלום Invoice-123']))
        ->outputStringsOnly()
        ->isolateRtlUnsafeValues()
        ->getFieldsWithValue();

    expect($formatted[0]['value'])
        ->toBe('שלום Invoice-123');
});

it('isolates uploaded-file links in display output', function () {
    $form = bidiPlainValueForm($this, 'files');

    $formatted = (new FormSubmissionFormatter($form, ['answer' => ['invoice-123.pdf']]))
        ->outputStringsOnly()
        ->createLinks()
        ->isolateRtlUnsafeValues()
        ->getFieldsWithValue();

    expect($formatted[0]['value'])
        ->toStartWith(BidiIsolate::LRI)
        ->and($formatted[0]['value'])->toEndWith(BidiIsolate::PDI)
        ->and(BidiIsolate::strip($formatted[0]['value']))->toContain('<a href=');
});

it('keeps ordinary values free of isolates for exports and webhooks', function () {
    $form = bidiPlainValueForm($this, 'phone_number');

    $formatted = (new FormSubmissionFormatter($form, ['answer' => '+972-50-123-4567']))
        ->outputStringsOnly()
        ->getFieldsWithValue();

    expect($formatted[0]['value'])->toBe('+972-50-123-4567')
        ->and($formatted[0]['value'])->not->toContain(BidiIsolate::LRI)
        ->and($formatted[0]['value'])->not->toContain(BidiIsolate::PDI);
});

it('uses readable separators for displayed multi-value answers without changing exports', function () {
    $form = bidiPlainValueForm($this, 'multi_select');
    $answers = ['עברית', 'English'];

    $display = (new FormSubmissionFormatter($form, ['answer' => $answers]))
        ->outputStringsOnly()
        ->isolateRtlUnsafeValues()
        ->getFieldsWithValue();
    $export = (new FormSubmissionFormatter($form, ['answer' => $answers]))
        ->outputStringsOnly()
        ->getFieldsWithValue();

    expect($display[0]['value'])->toBe('עברית, English')
        ->and($export[0]['value'])->toBe('עברית,English');
});
