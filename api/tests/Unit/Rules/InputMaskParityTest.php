<?php

use App\Rules\InputMaskRule;

/**
 * The respondent's browser formats a masked answer
 * (client/composables/useInputMask.js) and this rule judges the stored result.
 * Both suites read one fixture, so the client cannot go back to storing a
 * spelling of a complete answer that the rule rejects.
 *
 * @see client/test/fixtures/input-mask-parity.json
 * @see client/test/unit/input-mask-parity.test.ts
 */
function inputMaskParityCases(): array
{
    // Resolved relative to this file: Pest unit tests do not boot the
    // Laravel application, so base_path() is not available.
    $path = __DIR__ . '/../../../../client/test/fixtures/input-mask-parity.json';

    if (!is_file($path)) {
        throw new RuntimeException("Input mask parity fixture not found at {$path}.");
    }

    $cases = json_decode((string) file_get_contents($path), true, 512, JSON_THROW_ON_ERROR);

    return collect($cases)
        ->mapWithKeys(fn (array $case) => ["{$case['mask']} {$case['stored']}" => [$case]])
        ->all();
}

describe('InputMaskRule parity with the client formatter', function () {
    it('accepts what the client stores for a complete answer, and only that', function (array $case) {
        $failed = false;
        (new InputMaskRule($case['mask']))->validate('field', $case['stored'], function () use (&$failed) {
            $failed = true;
        });

        expect(!$failed)->toBe($case['accepted']);
    })->with(inputMaskParityCases());

    it('covers an optional slot left empty and one filled', function () {
        $stored = collect(inputMaskParityCases())->map(fn (array $args) => $args[0]['stored']);

        expect($stored)->toContain('12-3456', '123-4567');
    });
});
