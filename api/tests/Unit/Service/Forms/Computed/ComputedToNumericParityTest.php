<?php

use App\Service\Forms\Computed\ComputedFieldResolver;

/**
 * The client resolves computed fields live, so a respondent watches the total
 * change as she types; the server resolves them again on submit and stores its
 * own answer. Two coercions of the same string drift silently, and this one
 * did: `is_numeric()` here read `1e3` as 1000 while a hand-rolled
 * decimals-only pattern in the browser read it as 1, so the number on screen
 * and the number saved against the submission were a thousand apart.
 *
 * Both suites assert the same fixture, so a change on either side that is not
 * mirrored fails on both.
 *
 * @see client/test/fixtures/computed-to-numeric.json
 * @see client/test/unit/computed-to-numeric-parity.test.ts
 */
function computedToNumericParityCases(): array
{
    // Resolved relative to this file rather than via base_path(): Pest unit
    // tests do not boot the Laravel application.
    $path = __DIR__ . '/../../../../../../client/test/fixtures/computed-to-numeric.json';

    if (!is_file($path)) {
        throw new RuntimeException(
            "Numeric coercion parity fixture not found at {$path}. It is the shared contract between "
            . 'ComputedFieldResolver::toNumeric() and client/lib/forms/computed/timeDifference.js and must not be removed.'
        );
    }

    $fixture = json_decode((string) file_get_contents($path), true, 512, JSON_THROW_ON_ERROR);

    return collect($fixture['cases'])
        ->mapWithKeys(fn (array $case) => [$case['name'] => [$case]])
        ->all();
}

describe('ComputedFieldResolver::toNumeric parity', function () {
    it('matches the shared client fixture', function (array $case) {
        $method = new ReflectionMethod(ComputedFieldResolver::class, 'toNumeric');
        $method->setAccessible(true);

        $actual = $method->invoke(app(ComputedFieldResolver::class), $case['value']);

        if ($case['expected'] === null) {
            expect($actual)->toBeNull();

            return;
        }

        expect($actual)->toEqualWithDelta((float) $case['expected'], 0.000001);
    })->with(computedToNumericParityCases());
});
