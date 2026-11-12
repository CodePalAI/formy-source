<?php

use App\Service\Forms\Computed\OptionScoreResolver;

/**
 * The client scores the answers too, so a respondent can watch the total climb
 * as she picks. Two implementations of the same points table drift, and drift
 * here is invisible: the quiz shows one score and a different one is stored
 * against the submission - and the result paragraph the author wrote for
 * "60-80" is chosen off the stored one.
 *
 * Both suites assert the same fixture, so a change on either side that is not
 * mirrored fails on both.
 *
 * @see client/test/fixtures/computed-option-scores.json
 * @see client/test/unit/computed-option-scores.test.ts
 */
function optionScoreParityCases(): array
{
    // Resolved relative to this file rather than via base_path(): Pest unit
    // tests do not boot the Laravel application.
    $path = __DIR__ . '/../../../../../../client/test/fixtures/computed-option-scores.json';

    if (!is_file($path)) {
        throw new RuntimeException(
            "Option score parity fixture not found at {$path}. It is the shared contract between "
            . 'OptionScoreResolver.php and client/lib/forms/computed/optionScores.js and must not be removed.'
        );
    }

    $fixture = json_decode((string) file_get_contents($path), true, 512, JSON_THROW_ON_ERROR);

    return collect($fixture['cases'])
        ->mapWithKeys(fn (array $case) => [$case['name'] => [$case]])
        ->all();
}

describe('OptionScoreResolver parity', function () {
    it('matches the shared client fixture', function (array $case) {
        $actual = OptionScoreResolver::apply($case['properties'], $case['values']);

        expect(array_keys($actual))->toEqual(array_keys($case['expected']));

        foreach ($case['expected'] as $fieldId => $expected) {
            if (is_int($expected) || is_float($expected)) {
                // PHP scores in floats, JSON and JS do not distinguish.
                expect(abs($actual[$fieldId] - $expected))
                    ->toBeLessThan(1e-9, "field {$fieldId}");

                continue;
            }

            expect($actual[$fieldId])->toEqual($expected, "field {$fieldId}");
        }
    })->with(optionScoreParityCases());

    it('covers a scored answer, an unscored field and an unanswered one, so an empty fixture cannot pass', function () {
        $cases = collect(optionScoreParityCases())->map(fn (array $args) => $args[0]);

        expect($cases->count())->toBeGreaterThanOrEqual(3);

        // A field the resolver rewrote to a number.
        expect($cases->filter(fn (array $case) => collect($case['expected'])
            ->contains(fn ($value) => is_int($value) || is_float($value))))->not->toBeEmpty();

        // A field it deliberately left as the label it was given.
        expect($cases->filter(fn (array $case) => collect($case['expected'])
            ->contains(fn ($value) => is_string($value) && $value !== '')))->not->toBeEmpty();

        // A field it left missing, so a half-finished quiz blanks the total.
        expect($cases->filter(fn (array $case) => collect($case['expected'])
            ->contains(fn ($value) => $value === null)))->not->toBeEmpty();
    });
});

describe('OptionScoreResolver', function () {
    it('leaves the submission it was given untouched', function () {
        // The labels are what the results table, notifications and exports
        // show; only the formula's view of the answer is numeric.
        $properties = [[
            'id' => 'q1',
            'type' => 'select',
            'option_scores_enabled' => true,
            'select' => ['options' => [['id' => 'a', 'name' => 'כן', 'score' => 4]]],
        ]];
        $values = ['q1' => 'כן'];

        OptionScoreResolver::apply($properties, $values);

        expect($values)->toEqual(['q1' => 'כן']);
    });

    it('survives a properties array that is not shaped like fields', function () {
        expect(OptionScoreResolver::apply([null, 'nonsense', ['type' => 'select']], ['q1' => 'כן']))
            ->toEqual(['q1' => 'כן']);
    });
});
