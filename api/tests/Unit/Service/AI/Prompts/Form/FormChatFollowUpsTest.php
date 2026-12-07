<?php

use App\Service\AI\Prompts\Form\FormChatOperationSchemas;

/**
 * Suggestions attached to a turn that already did its work.
 *
 * The prompt's standing rule is "act, do not ask", because every message costs
 * the owner part of a small monthly allowance and a turn that only asks has
 * spent it for nothing. These do not soften that rule: the work is done, the
 * summary stands alone, and clicking one only fills the message box.
 */
it('keeps a well formed suggestion', function () {
    $result = FormChatOperationSchemas::sanitize([
        ['label' => 'לשנות גם את סעיף 4', 'prompt' => 'שנה גם את סעיף 4 לאותו נוסח'],
    ]);

    expect($result)->toBe([
        ['label' => 'לשנות גם את סעיף 4', 'prompt' => 'שנה גם את סעיף 4 לאותו נוסח'],
    ]);
});

it('returns nothing when the turn suggested nothing', function () {
    expect(FormChatOperationSchemas::sanitize([]))->toBe([])
        ->and(FormChatOperationSchemas::sanitize(null))->toBe([])
        ->and(FormChatOperationSchemas::sanitize('nope'))->toBe([]);
});

// A third turns a reply into a menu, and the owner stops reading what the
// assistant did in order to scan what it is offering.
it('never returns more than the reply can carry', function () {
    $many = array_fill(0, 6, ['label' => 'הצעה', 'prompt' => 'עשה משהו']);

    expect(FormChatOperationSchemas::sanitize($many))
        ->toHaveCount(FormChatOperationSchemas::MAX_FOLLOW_UPS);
});

it('drops one missing either half', function () {
    $result = FormChatOperationSchemas::sanitize([
        ['label' => '', 'prompt' => 'שנה משהו'],
        ['label' => 'הצעה', 'prompt' => '   '],
        ['label' => 'הצעה תקינה', 'prompt' => 'שנה את הכותרת'],
    ]);

    expect($result)->toBe([['label' => 'הצעה תקינה', 'prompt' => 'שנה את הכותרת']]);
});

// Unlike a button label there is no Hebrew default behind a suggestion, so an
// English one is dropped rather than repaired - and never allowed to cost the
// edit the owner actually paid for.
it('drops an English suggestion rather than showing it', function () {
    $result = FormChatOperationSchemas::sanitize([
        ['label' => 'Change section 4 too', 'prompt' => 'Also change section 4'],
        ['label' => 'להפוך גם את הטלפון לחובה', 'prompt' => 'הפוך את שדה הטלפון לשדה חובה'],
    ]);

    expect($result)->toBe([
        ['label' => 'להפוך גם את הטלפון לחובה', 'prompt' => 'הפוך את שדה הטלפון לשדה חובה'],
    ]);
});

it('is required by the response schema, so a turn cannot omit it', function () {
    $schema = FormChatOperationSchemas::build();

    expect($schema['required'])->toContain('follow_ups')
        ->and($schema['properties']['follow_ups']['maxItems'])->toBe(FormChatOperationSchemas::MAX_FOLLOW_UPS);
});
