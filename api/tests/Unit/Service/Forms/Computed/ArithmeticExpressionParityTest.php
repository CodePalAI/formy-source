<?php

use App\Service\Forms\Computed\ArithmeticExpressionEvaluator;

/**
 * The client ships a second implementation of this evaluator so a respondent
 * can watch a running total and an author can be told a formula will never
 * evaluate. Two implementations of the same rules drift, and drift here is
 * invisible: the form shows one number and a different one is persisted.
 *
 * Both suites assert the same fixture, so a change on either side that is not
 * mirrored fails on both.
 *
 * @see client/test/fixtures/computed-expression-parity.json
 * @see client/test/unit/computed-expression-parity.test.ts
 */
function arithmeticParityCases(): array
{
    // Resolved relative to this file rather than via base_path(): Pest unit
    // tests do not boot the Laravel application.
    $path = __DIR__ . '/../../../../../../client/test/fixtures/computed-expression-parity.json';

    if (!is_file($path)) {
        throw new RuntimeException(
            "Arithmetic parity fixture not found at {$path}. It is the shared contract between "
            . 'ArithmeticExpressionEvaluator.php and client/lib/forms/computed/evaluateExpression.js '
            . 'and must not be removed.'
        );
    }

    $cases = json_decode((string) file_get_contents($path), true, 512, JSON_THROW_ON_ERROR);

    return collect($cases)
        ->mapWithKeys(fn (array $case) => [json_encode($case['expression']) => [$case]])
        ->all();
}

describe('ArithmeticExpressionEvaluator parity', function () {
    it('matches the shared client fixture', function (array $case) {
        $actual = (new ArithmeticExpressionEvaluator())->evaluate($case['expression']);

        if ($case['expected'] === null) {
            expect($actual)->toBeNull();

            return;
        }

        expect($actual)->not->toBeNull();
        expect(abs($actual - $case['expected']))->toBeLessThan(1e-9);
    })->with(arithmeticParityCases());

    it('covers both a successful and a rejected expression, so an empty fixture cannot pass', function () {
        $expectations = collect(arithmeticParityCases())->map(fn (array $args) => $args[0]['expected']);

        expect($expectations->filter(fn ($value) => $value !== null))->not->toBeEmpty();
        expect($expectations->filter(fn ($value) => $value === null))->not->toBeEmpty();
    });
});
