<?php

use App\Jobs\Form\Concerns\RefundsFailedAiGeneration;

/**
 * A number in prose is a promise about billing, and the one place a customer
 * looks when a charge surprises them. The refund cap lives in a private
 * constant that any of us could tune without ever opening `docs/`, and the
 * page would go on stating the old figure indefinitely — confidently, and to
 * someone who is already unhappy about a charge.
 *
 * The whole point of the work this test belongs to is that documentation which
 * cannot be checked is documentation that will eventually be wrong. So this
 * checks it.
 */
it('documents the same no-change refund cap the code enforces', function () {
    $reflection = new ReflectionClass(RefundsFailedAiGeneration::class);
    $cap = $reflection->getConstant('MAX_EMPTY_TURN_REFUNDS_PER_PERIOD');

    expect($cap)->toBeInt();

    $page = file_get_contents(base_path('../docs/features/ai-form-editor.mdx'));

    $claims = ["**{$cap}**", "does not count against the {$cap} above"];

    $missing = array_values(array_filter($claims, fn ($claim) => ! str_contains($page, $claim)));

    expect($missing)->toBe(
        [],
        "The refund cap is {$cap}. docs/features/ai-form-editor.mdx is missing: " . implode(' | ', $missing)
    );
});
