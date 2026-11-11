<?php

use App\Service\AI\Prompts\Form\BotProtectionClarification;
use App\Service\AI\Prompts\Form\FormClarifications;

/**
 * Bot protection used to be switched on by the generator for "public forms that
 * attract spam", which is nearly everything anyone generates. These cover the
 * three outcomes that replaced it.
 */

/**
 * @param  array<string, mixed>  $overrides
 */
function botProtectionBlueprint(array $overrides = []): array
{
    return array_merge([
        'title' => 'טופס יצירת קשר',
        'use_captcha' => true,
        'properties' => [
            ['type' => 'text', 'name' => 'שם מלא', 'ref' => 'full_name'],
        ],
    ], $overrides);
}

it('turns protection off and asks once when the model added it by itself', function () {
    [$form, $questions] = BotProtectionClarification::apply(
        botProtectionBlueprint(),
        [],
        'טופס יצירת קשר לעסק שלי',
    );

    expect($form['use_captcha'])->toBeFalse()
        ->and($questions)->toHaveCount(1)
        ->and($questions[0]['header'])->toBe('הגנה מספאם');
});

// The recommended option has to be the one the form already reflects: it is
// what an author who skips the screen gets, and what automatic mode applies.
it('recommends leaving protection off', function () {
    $question = BotProtectionClarification::question();
    $recommended = collect($question['options'])->firstWhere('recommended', true);

    expect($recommended['label'])->toBe('בלי אימות')
        ->and($recommended['instruction'])->toBeNull()
        ->and($recommended)->not->toHaveKey('form_settings');
});

// The editing endpoint can only add, change, move and delete blocks, so the
// "yes" answer cannot be an instruction to a model. It is a settings patch the
// client applies itself.
it('carries the opt-in as a settings patch rather than an instruction', function () {
    $question = BotProtectionClarification::question();
    $optIn = collect($question['options'])->firstWhere('recommended', false);

    expect($optIn['instruction'])->toBeNull()
        ->and($optIn['form_settings'])->toBe(['use_captcha' => true]);
});

it('leaves protection alone when the author asked for it', function (string $prompt) {
    [$form, $questions] = BotProtectionClarification::apply(botProtectionBlueprint(), [], $prompt);

    expect($form['use_captcha'])->toBeTrue()
        ->and($questions)->toBeEmpty();
})->with([
    'Hebrew captcha' => 'טופס יצירת קשר עם קפצ\'ה',
    'Hebrew spam' => 'טופס לידים שחוסם ספאם',
    'Hebrew bots' => 'טופס עם הגנה מפני בוטים',
    'Hebrew junk mail' => 'טופס פניות בלי דואר זבל',
    'English' => 'Contact form with recaptcha please',
]);

// The words have to be about bot protection, not merely contain the letters.
// `זבל` is spam only in "דואר זבל"; on its own it is household rubbish, and a
// municipal refuse form would have kept a CAPTCHA nobody asked for.
it('does not read an ordinary subject as a request', function (string $prompt) {
    [$form, $questions] = BotProtectionClarification::apply(botProtectionBlueprint(), [], $prompt);

    expect($form['use_captcha'])->toBeFalse()
        ->and($questions)->toHaveCount(1);
})->with([
    'refuse collection' => 'טופס בקשה לפינוי זבל מהרחוב',
    'plain contact form' => 'טופס יצירת קשר לעסק שלי',
    'leads' => 'טופס לידים לסוכנות נדל"ן',
]);

it('does nothing at all when the model left protection off', function () {
    $blueprint = botProtectionBlueprint(['use_captcha' => false]);

    [$form, $questions] = BotProtectionClarification::apply($blueprint, [], 'טופס יצירת קשר');

    expect($form)->toBe($blueprint)
        ->and($questions)->toBeEmpty();
});

// Turning it off is the important half; the question is the courtesy. When the
// model already used every slot, the courtesy is what gives way — the author
// can still add protection from the palette in one click.
it('still turns protection off when the question budget is full', function () {
    $full = array_fill(0, FormClarifications::MAX_QUESTIONS, ['header' => 'חתימה']);

    [$form, $questions] = BotProtectionClarification::apply(
        botProtectionBlueprint(),
        $full,
        'טופס יצירת קשר',
    );

    expect($form['use_captcha'])->toBeFalse()
        ->and($questions)->toHaveCount(FormClarifications::MAX_QUESTIONS);
});

// The header sits in a chip beside the question, and the interface truncates
// anything longer.
it('keeps the header within the width the interface can show', function () {
    expect(mb_strlen(BotProtectionClarification::question()['header']))
        ->toBeLessThanOrEqual(FormClarifications::MAX_HEADER_CHARS);
});

it('asks last, after the questions about the form itself', function () {
    $existing = [['header' => 'חתימה'], ['header' => 'סכום כולל']];

    [, $questions] = BotProtectionClarification::apply(
        botProtectionBlueprint(),
        $existing,
        'טופס הצעת מחיר',
    );

    expect($questions)->toHaveCount(3)
        ->and($questions[2]['header'])->toBe('הגנה מספאם');
});
