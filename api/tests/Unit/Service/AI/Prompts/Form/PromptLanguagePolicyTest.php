<?php

use App\Service\AI\Prompts\Form\GenerateFormFieldsPrompt;
use App\Service\AI\Prompts\Form\GenerateFormPrompt;
use App\Service\AI\HebrewUserCopyGuard;
use App\Service\AI\UntranslatedCopyException;

function readPromptSystemMessage(string $promptClass): string
{
    $prompt = (new ReflectionClass($promptClass))->newInstanceWithoutConstructor();
    $method = new ReflectionMethod($promptClass, 'getSystemMessage');

    return $method->invoke($prompt);
}

it('generates complete forms only in Hebrew', function () {
    $message = readPromptSystemMessage(GenerateFormPrompt::class);

    expect($message)
        ->toContain('natural modern Hebrew')
        ->toContain('regardless of the language used in the form description')
        ->not->toContain('natural English');
});

it('generates added fields only in Hebrew', function () {
    $message = readPromptSystemMessage(GenerateFormFieldsPrompt::class);

    expect($message)
        ->toContain('natural modern Hebrew')
        ->toContain('regardless of the language of the existing form or field description');
});

it('rejects a generation written in the wrong language but permits native technical values', function () {
    HebrewUserCopyGuard::assertSpeaksHebrew([
        'title' => 'הרשמה לאירוע Google',
        'submit_button_text' => 'שליחת הרשמה',
        'properties' => [
            ['name' => 'כתובת אימייל', 'placeholder' => 'name@example.com'],
            ['name' => 'CRM'],
        ],
    ]);

    expect(fn () => HebrewUserCopyGuard::assertSpeaksHebrew([
        'title' => 'Event Registration',
        'submit_button_text' => 'Submit',
    ]))->toThrow(\UnexpectedValueException::class, 'Generated user-facing copy must be Hebrew.');
});

it('names the offending key, path and copy so the failure can be diagnosed', function () {
    // The report used to carry the bare sentence and nothing else: there was no
    // way to tell which string came back English, so a live failure could not be
    // reproduced from Sentry, let alone fixed.
    //
    // The blame also has to land on copy that is actually untranslated: a bare
    // acronym contains no Hebrew either, and reporting it would send whoever
    // reads this straight past the string that was really wrong.
    $violation = null;

    try {
        HebrewUserCopyGuard::assertSpeaksHebrew([
            'properties' => [
                ['name' => 'NPS'],
                ['name' => 'How did you hear about us?'],
            ],
        ]);
    } catch (UntranslatedCopyException $e) {
        $violation = $e;
    }

    expect($violation)->not->toBeNull()
        ->and($violation->getMessage())->toContain('Offending key: name')
        ->and($violation->key)->toBe('name')
        ->and($violation->path)->toBe('properties.1.name')
        ->and($violation->value)->toBe('How did you hear about us?')
        ->and($violation->context())->toBe([
            'copy_key' => 'name',
            'copy_path' => 'properties.1.name',
            'copy_value' => 'How did you hear about us?',
        ]);
});

it('drops untranslated copy that has a Hebrew default instead of losing the form', function () {
    // An English button label is a defect, but the product renders its own
    // Hebrew default when the key is absent - so dropping it costs nothing,
    // where throwing costs the user the whole generation they waited for.
    $repaired = HebrewUserCopyGuard::repair([
        'title' => 'טופס יצירת קשר',
        'submit_button_text' => 'Send request',
        'submitted_text' => 'Thanks for your submission!',
        'properties' => [
            ['name' => 'שם מלא', 'placeholder' => 'Your full name', 'help' => 'הקלידו שם מלא'],
        ],
    ]);

    HebrewUserCopyGuard::assertSpeaksHebrew($repaired);

    expect($repaired)->not->toHaveKey('submit_button_text')
        ->and($repaired)->not->toHaveKey('submitted_text')
        ->and($repaired['properties'][0])->not->toHaveKey('placeholder')
        ->and($repaired['title'])->toBe('טופס יצירת קשר')
        ->and($repaired['properties'][0]['name'])->toBe('שם מלא')
        ->and($repaired['properties'][0]['help'])->toBe('הקלידו שם מלא');
});

it('keeps untranslated copy that has no Hebrew default, and reports it', function () {
    // This used to throw, and the throw is what cost a real owner two paid
    // generations: her business is called "DNA Essence Session", the model put
    // that in the title exactly as the prompt invited it to, and a form that was
    // otherwise entirely Hebrew was destroyed over one proper noun.
    //
    // No test over a bare string can tell an untranslatable proper noun from a
    // label the model failed to translate, so neither can the guard. A blemish
    // the author fixes in the editor is not worth a refund and an error page.
    $form = HebrewUserCopyGuard::repair([
        'title' => 'DNA Essence Session',
        'properties' => [
            ['name' => 'שם מלא', 'placeholder' => 'John Doe'],
            ['name' => 'Full name'],
        ],
    ]);

    HebrewUserCopyGuard::assertSpeaksHebrew($form);

    expect($form['title'])->toBe('DNA Essence Session')
        ->and($form['properties'][1]['name'])->toBe('Full name')
        ->and(HebrewUserCopyGuard::untranslatedSubstantiveCopy($form))
        ->toBe(['title', 'properties.1.name']);
});

it('reports nothing when every substantive string is Hebrew or a native technical value', function () {
    expect(HebrewUserCopyGuard::untranslatedSubstantiveCopy([
        'title' => 'סקר שביעות רצון Google',
        'properties' => [
            ['name' => 'דירוג', 'placeholder' => 'name@example.com'],
            ['name' => 'NPS'],
        ],
    ]))->toBe([]);
});

it('reads Hebrew through markup, so an HTML paragraph is not mistaken for English', function () {
    // `content` and `description` hold HTML. Judging the raw string would let a
    // tag name decide the language of the copy inside it.
    expect(HebrewUserCopyGuard::containsHebrew('<p><b>תודה שמילאתם</b></p>'))->toBeTrue()
        ->and(HebrewUserCopyGuard::containsHebrew('<p><b>Thanks</b></p>'))->toBeFalse();

    HebrewUserCopyGuard::assertSpeaksHebrew(['content' => '<h1>פרטים אישיים</h1>']);
});

it('forbids invented payment and recurring charge claims', function () {
    $formMessage = readPromptSystemMessage(GenerateFormPrompt::class);
    $fieldMessage = readPromptSystemMessage(GenerateFormFieldsPrompt::class);

    foreach ([$formMessage, $fieldMessage] as $message) {
        expect($message)
            ->toContain('PAYMENT SAFETY')
            ->toContain('Never claim')
            ->toContain('recurring billing is active')
            ->toContain('Stripe processes the form');
    }
});

it('keeps a generated form whose only English is copy the product can default', function () {
    // The whole generation used to be thrown away over this: the user waited
    // out two OpenAI calls and got "generation failed" because the model
    // labelled one button in English (Sentry FORMY-PHP-2GD).
    $prompt = (new ReflectionClass(GenerateFormPrompt::class))->newInstanceWithoutConstructor();
    $prompt->formPrompt = 'טופס יצירת קשר';
    $prompt->params = ['presentation_style' => 'classic'];

    $form = $prompt->processOutput([
        'title' => 'טופס יצירת קשר',
        'submit_button_text' => 'Send',
        'properties' => [
            ['type' => 'text', 'ref' => 'full_name', 'name' => 'שם מלא', 'placeholder' => 'Your name'],
        ],
    ]);

    expect($form['title'])->toBe('טופס יצירת קשר')
        ->and($form)->not->toHaveKey('submit_button_text')
        ->and($form['properties'][0]['name'])->toBe('שם מלא')
        ->and($prompt->droppedCopy())->toBe(['submit_button_text', 'properties.0.placeholder']);
});

it('only fails over copy the product has no default for', function () {
    // Pinned deliberately: everything else the guard watches is dropped and
    // replaced by the product's own Hebrew default, so adding a key here means
    // choosing to lose whole generations over it. Each of the keys below is
    // the substance the user asked for — a block with no name is not a block.
    $fatal = (new ReflectionClass(HebrewUserCopyGuard::class))->getConstant('SUBSTANTIVE_KEYS');

    expect($fatal)->toBe(['content', 'description', 'label', 'name', 'text', 'title']);
});

it('drops every untranslated key that has a Hebrew default rather than failing', function () {
    // Each of these renders a default when absent: the buttons fall back to
    // `$t('forms.buttons.*')`, `success_cta_text` hides the CTA entirely,
    // `error_message` falls back to `trans('validation.invalid_input')`, and
    // `seo_meta` falls back to the form's own title and description.
    $payload = [
        'title' => 'סקר שביעות רצון',
        'closed_text' => 'This form is closed.',
        'submitted_text' => 'Thanks for your response.',
        'success_cta_text' => 'Back to site',
        'max_submissions_reached_text' => 'No more responses.',
        'editable_submissions_button_text' => 'Edit response',
        're_fill_button_text' => 'Fill again',
        'seo_meta' => ['page_title' => 'Satisfaction survey', 'page_description' => 'Tell us how we did'],
        'properties' => [
            [
                'name' => 'דירוג',
                'placeholder' => 'Pick a score',
                'help' => 'Optional',
                'empty_text' => 'Nothing yet',
                'negative_text' => 'End is before start',
                'validation' => ['error_message' => 'Please pick a score'],
            ],
        ],
    ];

    $removed = [];
    $repaired = HebrewUserCopyGuard::repair($payload, $removed);

    HebrewUserCopyGuard::assertSpeaksHebrew($repaired);

    expect($repaired['title'])->toBe('סקר שביעות רצון')
        ->and($repaired['properties'][0]['name'])->toBe('דירוג')
        ->and($repaired['seo_meta'])->toBe([])
        ->and($repaired['properties'][0]['validation'])->toBe([])
        ->and($removed)->toBe([
            'closed_text',
            'submitted_text',
            'success_cta_text',
            'max_submissions_reached_text',
            'editable_submissions_button_text',
            're_fill_button_text',
            'seo_meta.page_title',
            'seo_meta.page_description',
            'properties.0.placeholder',
            'properties.0.help',
            'properties.0.empty_text',
            'properties.0.negative_text',
            'properties.0.validation.error_message',
        ]);
});

/**
 * The instruction and the guard have to describe the same rule.
 *
 * They did not. The system message allowed brand names to "remain in their
 * native form", and a form built for a business called "DNA Essence Session |
 * Journey Before Ink" came back titled exactly that — a permission the model
 * had been given. The guard then failed the whole generation, because a title
 * was substantive: there was no Hebrew default to fall back to. The owner lost
 * a paid generation for copy the prompt had invited.
 *
 * So the prompt now states the rule the guard prefers: a brand name may appear,
 * but never alone in a string that should contain Hebrew. And the guard no
 * longer destroys the form when the model ignores that — instructions are
 * requests, not guarantees, and the failure they were guarding against is not
 * worth what it cost.
 */
it('tells the model the rule the guard prefers, and survives it being ignored', function () {
    $message = readPromptSystemMessage(GenerateFormPrompt::class);

    expect($message)->toContain('must itself contain Hebrew');

    // The example the prompt gives has to survive the guard it is teaching.
    HebrewUserCopyGuard::assertSpeaksHebrew(['title' => 'טופס הרשמה - DNA Essence Session']);

    // And the shape it discourages must no longer cost the owner the form:
    // this is the exact blueprint that produced the incident.
    $form = [
        'title' => 'DNA Essence Session | Journey Before Ink',
        'properties' => [['name' => 'שם מלא'], ['name' => 'טלפון']],
    ];

    HebrewUserCopyGuard::assertSpeaksHebrew($form);

    expect(HebrewUserCopyGuard::untranslatedSubstantiveCopy($form))->toBe(['title']);
});
