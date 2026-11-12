<?php

use App\Rules\RepeaterValidationRule;
use Tests\TestCase;

uses(TestCase::class);

/**
 * The client ships a second implementation of the totals guard so a respondent
 * can watch the lines add up while they type. Two implementations of one rule
 * drift, and the drift is only visible to the person who loses the argument:
 * the form shows an invoice balanced, and the submission is then refused for a
 * difference the form said was not there.
 *
 * Both suites assert the same fixture, so a change on either side that is not
 * mirrored fails on both.
 *
 * @see client/test/fixtures/repeater-totals-parity.json
 * @see client/test/unit/repeater-totals-parity.test.ts
 */
function repeaterTotalsParityCases(): array
{
    // Resolved relative to this file rather than via base_path(): Pest unit
    // tests do not boot the Laravel application.
    $path = __DIR__ . '/../../../../client/test/fixtures/repeater-totals-parity.json';

    if (!is_file($path)) {
        throw new RuntimeException(
            "Repeater totals parity fixture not found at {$path}. It is the shared contract between "
            . 'RepeaterValidationRule.php and client/lib/forms/repeater.js and must not be removed.'
        );
    }

    $cases = json_decode((string) file_get_contents($path), true, 512, JSON_THROW_ON_ERROR);

    return collect($cases)
        ->mapWithKeys(fn (array $case) => [$case['name'] => [$case]])
        ->all();
}

function repeaterTotalsParityProperty(): array
{
    return [
        'id' => 'lines',
        'name' => 'סעיפים תקציביים',
        'type' => 'repeater',
        'entry_label' => 'סעיף',
        'total_field' => 'amount',
        'total_must_equal' => 'invoice-total',
        'total_label' => 'סכום החשבונית',
        'repeater' => [
            'fields' => [
                ['id' => 'amount', 'name' => 'סכום', 'type' => 'number'],
            ],
        ],
    ];
}

describe('repeater totals parity', function () {
    it('matches the shared client fixture', function (array $case) {
        $failures = [];

        $rule = new RepeaterValidationRule(
            repeaterTotalsParityProperty(),
            true,
            ['invoice-total' => $case['expected']],
        );

        $rule->validate('lines', $case['entries'], function ($message) use (&$failures) {
            $failures[] = $message;
        });

        $mismatches = array_values(array_filter(
            $failures,
            fn (string $message) => str_contains($message, 'סכום החשבונית'),
        ));

        // `balanced: null` is "the guard does not apply". The client returns no
        // state at all and the server returns before comparing anything, so on
        // both sides the respondent is told nothing — the same outcome as lines
        // that do add up, and the reason both spellings assert no complaint.
        expect($mismatches)->toHaveCount($case['balanced'] === false ? 1 : 0, $case['name']);
    })->with(repeaterTotalsParityCases());

    it('covers balanced, unbalanced and inapplicable cases, so a hollowed-out fixture cannot pass', function () {
        $outcomes = collect(repeaterTotalsParityCases())->map(fn (array $args) => $args[0]['balanced']);

        expect($outcomes->filter(fn ($value) => $value === true))->not->toBeEmpty();
        expect($outcomes->filter(fn ($value) => $value === false))->not->toBeEmpty();
        expect($outcomes->filter(fn ($value) => $value === null))->not->toBeEmpty();
    });
});
