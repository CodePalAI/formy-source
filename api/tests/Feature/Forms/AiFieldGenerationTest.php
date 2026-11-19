<?php

use App\Service\AI\Prompts\Form\GenerateFormFieldsPrompt;

/**
 * The in-form "add a field with AI" pipeline, exercised from the model's answer
 * onwards. The call itself is not made here — what matters is what happens to
 * the answer: it is sanitized through the same path the form chat uses, so a
 * field added this way is configured as carefully as one the whole-form
 * generator writes, and a formula it contains points at real blocks.
 *
 * A Feature test rather than a unit one because constructing a prompt builds an
 * OpenAI client, which needs the container.
 */

/** A block in the shape the model emits: `core` nested, absent values null. */
function generatedBlock(string $type, array $core = [], array $extra = []): array
{
    return array_merge([
        'type' => $type,
        'core' => array_merge([
            'ref' => null,
            'name' => 'שאלה',
            'help' => null,
            'hidden' => null,
            'required' => null,
            'placeholder' => null,
            'width' => null,
            'disabled' => null,
            'prefill' => null,
            'help_position' => null,
        ], $core),
    ], $extra);
}

it('resolves a generated formula against the ids of blocks already in the form', function () {
    // The whole point of sending ids: a `computed` block added to an existing
    // form has to point at that form's blocks, not at a ref that means nothing
    // once the field lands in the editor. This is the capability the field
    // generator used to lack entirely.
    $existing = [
        ['id' => '11111111-1111-4111-8111-111111111111', 'name' => 'מחיר', 'type' => 'number'],
        ['id' => '22222222-2222-4222-8222-222222222222', 'name' => 'כמות', 'type' => 'number'],
    ];

    $fields = (new GenerateFormFieldsPrompt('סכום לתשלום', 'הזמנה', $existing))
        ->processOutput(['properties' => [
            generatedBlock('computed', ['name' => 'סה"כ'], ['formula' => '{b1} * {b2}']),
        ]]);

    expect($fields)->toHaveCount(1)
        ->and($fields[0]['formula'])
        ->toBe('{11111111-1111-4111-8111-111111111111} * {22222222-2222-4222-8222-222222222222}');
});

it('returns only the blocks it generated, not the form it was given for context', function () {
    // The existing blocks travel in so refs and payment wording can be judged
    // against the real form; handing them back would duplicate the whole form
    // into the editor.
    $existing = [
        ['id' => '11111111-1111-4111-8111-111111111111', 'name' => 'שם', 'type' => 'text'],
    ];

    $fields = (new GenerateFormFieldsPrompt('הוסיפו אימייל', 'טופס', $existing))
        ->processOutput(['properties' => [
            generatedBlock('email', ['name' => 'אימייל'], ['max_char_limit' => 500]),
        ]]);

    expect($fields)->toHaveCount(1)
        ->and($fields[0]['name'])->toBe('אימייל')
        ->and($fields[0]['id'])->not->toBe('11111111-1111-4111-8111-111111111111');
});

it('drops a generated block that promises a charge the form cannot make', function () {
    $fields = (new GenerateFormFieldsPrompt('תשלום', 'טופס', []))
        ->processOutput(['properties' => [
            generatedBlock('nf-text', ['name' => 'תשלום'], [
                'content' => '<p>כרטיס האשראי שלכם יחויב.</p>',
                'align' => 'right',
            ]),
        ]]);

    expect($fields)->toBe([]);
});

it('configures a generated choice field for the mode the form is presented in', function () {
    $fields = (new GenerateFormFieldsPrompt('עיר', 'טופס', [], ['presentation_style' => 'focused']))
        ->processOutput(['properties' => [
            generatedBlock('select', ['name' => 'עיר'], [
                'select' => ['options' => [['name' => 'תל אביב', 'id' => 'a'], ['name' => 'חיפה', 'id' => 'b']]],
                'without_dropdown' => true,
                'allow_creation' => true,
                'shuffle_options' => false,
            ]),
        ]]);

    // Focused mode renders a small choice set through its own selector, which
    // means turning the radio-button rendering off.
    expect($fields[0]['without_dropdown'])->toBeFalse()
        ->and($fields[0]['allow_creation'])->toBeFalse();
});

it('rejects a choice field the respondent could never answer', function () {
    // Previously the field generator only flattened and stamped ids, so an
    // optionless choice field landed in the editor broken. It now goes through
    // the same sanitizer as every other AI path.
    $fields = (new GenerateFormFieldsPrompt('בחירה', 'טופס', []))
        ->processOutput(['properties' => [
            generatedBlock('select', ['name' => 'בחירה'], [
                'select' => ['options' => []],
                'without_dropdown' => false,
                'allow_creation' => false,
                'shuffle_options' => false,
            ]),
        ]]);

    expect($fields)->toBe([]);
});
