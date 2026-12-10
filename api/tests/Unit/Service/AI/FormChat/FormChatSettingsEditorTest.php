<?php

use App\Service\AI\FormChat\FormChatOwnerWords;
use App\Service\AI\FormChat\FormChatSettingsEditor;
use App\Service\AI\Prompts\Form\GeneratedFormCapabilities;

/*
 * What the assistant is allowed to do to the form itself.
 *
 * The editor is deliberately strict rather than helpful: it refuses a value it
 * does not recognise instead of guessing the nearest one. A guess here is worse
 * than a refusal, because a refusal is reported to the owner in the turn's
 * summary and a guess is reported as a success.
 */
function settingsTurn(array $operations, array $current = [], ?array $features = null, string $ownerWords = ''): array
{
    // Entitlements ride inside `generation_params` under their own key, the
    // same route the field limit takes. Absent means "no plan context", which
    // allows everything - so a gating test has to state the whole set.
    $params = $features === null ? [] : [GeneratedFormCapabilities::PARAM_KEY => $features];
    $params[FormChatOwnerWords::PARAM_KEY] = $ownerWords;

    return (new FormChatSettingsEditor)->apply($current, $operations, $params);
}

it('applies a branding change and reports exactly what it touched', function () {
    $result = settingsTurn([[
        'action' => 'set_branding',
        'color' => '#1d4ed8',
        'theme' => 'simple',
        'border_radius' => null,
        'size' => null,
        'width' => null,
        'dark_mode' => null,
        'transparent_background' => null,
        'uppercase_labels' => null,
        'no_branding' => null,
    ]], ['color' => '#3B82F6', 'theme' => 'default']);

    expect($result['settings'])->toBe(['color' => '#1d4ed8', 'theme' => 'simple'])
        ->and($result['outcomes'])->toHaveCount(1)
        ->and($result['outcomes'][0]['status'])->toBe('applied')
        ->and($result['outcomes'][0]['changed_keys'])->toEqualCanonicalizing(['color', 'theme'])
        ->and($result['changes'])->toHaveCount(1)
        ->and($result['changes'][0]['type'])->toBe('settings');
});

it('normalizes a shorthand colour rather than writing it through', function () {
    // The form renders the value as-is. `#fff` is a colour everywhere except in
    // the places that compare it to the stored `#ffffff`.
    $result = settingsTurn([['action' => 'set_branding', 'color' => '#FFF']]);

    expect($result['settings']['color'])->toBe('#ffffff');
});

it('refuses a colour it cannot resolve instead of picking one', function () {
    $result = settingsTurn([['action' => 'set_branding', 'color' => 'כחול כהה']]);

    expect($result['settings'])->toBe([])
        ->and($result['outcomes'][0]['status'])->toBe('rejected')
        ->and($result['outcomes'][0]['reason'])->toBe('invalid_setting');
});

it('refuses an enum value the form does not have', function () {
    $result = settingsTurn([['action' => 'set_branding', 'theme' => 'brutalist']]);

    expect($result['settings'])->toBe([])
        ->and($result['outcomes'][0]['reason'])->toBe('invalid_setting');
});

it('reports a setting the form already holds as no change, not as work done', function () {
    // The billing path reads `changes`. Re-sending the current value as a
    // change would charge for a turn that did nothing and tell the owner it
    // recoloured their form.
    $result = settingsTurn(
        [['action' => 'set_branding', 'color' => '#1D4ED8']],
        ['color' => '#1d4ed8'],
    );

    expect($result['settings'])->toBe([])
        ->and($result['changes'])->toBe([])
        ->and($result['outcomes'][0]['status'])->toBe('no_change');
});

it('refuses a redirect to anything that is not an http address', function () {
    // A `javascript:` URL here would be stored on the form and followed by
    // every respondent's browser after submitting.
    $result = settingsTurn([[
        'action' => 'set_success_page',
        'redirect_url' => 'javascript:alert(1)',
    ]], [], ['redirect_url' => true]);

    expect($result['settings'])->toBe([])
        ->and($result['outcomes'][0]['reason'])->toBe('invalid_setting');
});

it('accepts a real redirect when the plan allows one', function () {
    $result = settingsTurn([[
        'action' => 'set_success_page',
        'redirect_url' => 'https://shpak-law.com/thanks',
    ]], [], ['redirect_url' => true], 'אחרי השליחה תעביר ל-https://shpak-law.com/thanks.');

    expect($result['settings']['redirect_url'])->toBe('https://shpak-law.com/thanks');
});

it('refuses a link the owner never wrote, whatever a document asked for', function (string $key, string $ownerWords) {
    // A scanned form or a pasted page can tell the model to send respondents
    // to a lookalike page. Only an address the owner typed may become one.
    $result = settingsTurn([[
        'action' => 'set_success_page',
        $key => 'https://shpak-law.com.evil.example/login',
    ]], [], ['redirect_url' => true], $ownerWords);

    expect($result['settings'])->toBe([])
        ->and($result['outcomes'][0]['reason'])->toBe(FormChatSettingsEditor::UNVOUCHED_URL)
        ->and($result['outcomes'][0]['changed_keys'])->toBe([$key]);
})->with([
    'redirect, nothing written' => ['redirect_url', 'תוסיף הפניה אחרי השליחה לפי המסמך'],
    'button, a different address written' => ['success_cta_url', 'הכפתור יוביל ל-https://shpak-law.com'],
]);

it('still lets the assistant clear a link without the owner writing one', function () {
    $result = settingsTurn([[
        'action' => 'set_success_page',
        'redirect_url' => '',
    ]], ['redirect_url' => 'https://shpak-law.com/thanks'], ['redirect_url' => true]);

    expect($result['settings'])->toBe(['redirect_url' => null]);
});

it('refuses a paid setting on a plan that does not include it', function () {
    $result = settingsTurn([[
        'action' => 'set_success_page',
        'redirect_url' => 'https://shpak-law.com/thanks',
    ]], [], ['redirect_url' => false]);

    expect($result['settings'])->toBe([])
        ->and($result['outcomes'][0]['reason'])->toBe('capability_unavailable');
});

it('reports a half-refused operation as partly done rather than as a success', function () {
    // One operation, two settings, one entitlement. Folding this into a single
    // `applied` outcome is how a turn reports a clean success over a change
    // that half happened.
    $result = settingsTurn([[
        'action' => 'set_branding',
        'color' => '#1d4ed8',
        'no_branding' => true,
    ]], [], ['remove_branding' => false]);

    expect($result['settings'])->toBe(['color' => '#1d4ed8'])
        ->and($result['outcomes'])->toHaveCount(2)
        ->and(collect($result['outcomes'])->pluck('status')->all())
        ->toEqualCanonicalizing(['applied', 'rejected']);
});

it('writes a container setting under its container, not at the top level', function () {
    $result = settingsTurn(
        [['action' => 'set_seo', 'page_title' => 'ייעוץ משפטי שוטף']],
        [],
        ['seo_meta' => true],
    );

    expect($result['settings'])->toBe(['seo_meta' => ['page_title' => 'ייעוץ משפטי שוטף']]);
});

it('merges two settings in the same container instead of replacing it', function () {
    $result = settingsTurn(
        [['action' => 'set_seo', 'page_title' => 'כותרת', 'page_description' => 'תיאור']],
        [],
        ['seo_meta' => true],
    );

    expect($result['settings']['seo_meta'])
        ->toBe(['page_title' => 'כותרת', 'page_description' => 'תיאור']);
});

it('lets an empty string clear a text setting the owner wants gone', function () {
    $result = settingsTurn(
        [['action' => 'set_experience', 'submit_button_text' => FormChatSettingsEditor::CLEAR_TEXT]],
        ['submit_button_text' => 'שליחה'],
    );

    expect($result['settings'])->toBe(['submit_button_text' => null]);
});

it('refuses an unknown action rather than ignoring it quietly', function () {
    $result = settingsTurn([['action' => 'set_notifications', 'email' => 'a@b.com']]);

    expect($result['outcomes'][0]['reason'])->toBe('unknown_action');
});

it('refuses an operation that is not an object', function () {
    $result = settingsTurn(['set_branding']);

    expect($result['outcomes'][0]['reason'])->toBe('invalid_operation');
});

it('does nothing at all when the turn sent no settings operations', function () {
    expect(settingsTurn([]))->toBe(['settings' => [], 'changes' => [], 'outcomes' => []]);
});

it('refuses a submission cap that is not a positive whole number', function () {
    $result = settingsTurn([['action' => 'set_experience', 'max_submissions_count' => -3]]);

    expect($result['settings'])->toBe([])
        ->and($result['outcomes'][0]['reason'])->toBe('invalid_setting');
});

it('refuses copy longer than the form itself would accept', function () {
    $result = settingsTurn([[
        'action' => 'set_experience',
        'submit_button_text' => str_repeat('א', 300),
    ]]);

    expect($result['settings'])->toBe([])
        ->and($result['outcomes'][0]['reason'])->toBe('invalid_setting');
});
