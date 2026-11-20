<?php

use App\Rules\PropertyValidators\TypePropertyValidator;
use Tests\TestCase;

uses(TestCase::class);

/**
 * `negative_behavior` decides how a shorter-than-zero duration is read back.
 * The builder writes it, so the allowed list here and the option list in
 * `client/components/open/forms/fields/components/ComputedFieldOptions.vue`
 * have to agree — a value the panel offers but the validator rejects fails the
 * save with a 422 the author cannot act on.
 */
describe('computed negative_behavior validation', function () {
    $validate = fn (string $behavior) => (new TypePropertyValidator())->validate([
        'id' => 'stay',
        'name' => 'Stay',
        'type' => 'computed',
        'mode' => 'time_difference',
        'negative_behavior' => $behavior,
    ], 0, ['properties' => []]);

    it('accepts every behavior the builder offers', function () use ($validate) {
        foreach (['text', 'show', 'hide', 'overnight'] as $behavior) {
            expect($validate($behavior))->toBeEmpty();
        }
    });

    it('rejects an unknown behavior', function () use ($validate) {
        expect($validate('wrap_twice'))->not->toBeEmpty();
    });
});
