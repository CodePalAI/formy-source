<?php

use App\Service\AI\FormChat\FormChatEditor;
use App\Service\AI\Prompts\Form\FormChatEditPrompt;

/**
 * A form owner's longest blocks are their most valuable ones: terms of service,
 * a privacy notice, a signature declaration. They are also the ones the model
 * is least able to reproduce, because the listing it reads the form from is
 * abridged.
 *
 * These tests pin the contract that protects them — that no answer the model
 * can give is allowed to shorten a block the model was never shown in full.
 */
function longLegalText(int $length = 3_000): string
{
    return '<h2>תנאי תשלום</h2><p>' . str_repeat('התשלום החודשי ייגבה באמצעות הוראת קבע. ', (int) ceil($length / 40)) . '</p>';
}

function textContentBlock(string $content, string $name = 'תנאי השירות'): array
{
    return [
        'type' => 'nf-text',
        'core' => [
            'ref' => 'b1',
            'name' => $name,
            'help' => null,
            'hidden' => null,
            'required' => null,
            'placeholder' => null,
            'width' => null,
            'disabled' => null,
            'prefill' => null,
            'help_position' => null,
        ],
        'content' => $content,
        'align' => 'right',
    ];
}

function formWithLongText(string $content): array
{
    return [
        ['id' => '11111111-1111-4111-8111-111111111111', 'type' => 'nf-text', 'name' => 'תנאי השירות', 'content' => $content, 'align' => 'right'],
        ['id' => '22222222-2222-4222-8222-222222222222', 'type' => 'text', 'name' => 'שם מלא', 'required' => true],
    ];
}

it('keeps the full text of a long block when the model echoes the abridged listing back', function () {
    $original = longLegalText();
    $before = formWithLongText($original);

    // What the model reads the block as when the form *is* large enough to be
    // abridged — the only case where the fragment can reach it at all.
    $abridged = FormChatEditPrompt::readableSettings($before[0], 400)['content'];
    expect($abridged)->not->toBe($original)
        ->and($abridged)->toEndWith(FormChatEditPrompt::ABRIDGED_MARKER);

    // A faithful model copies the block from the listing, as the prompt tells it
    // to, and unknowingly hands back an abridged version of the owner's terms.
    $after = (new FormChatEditor())->apply($before, [
        ['action' => 'update', 'ref' => 'b1', 'block' => textContentBlock($abridged)],
    ]);

    expect($after['properties'][0]['content'])->toBe($original);
});

it('keeps the full text when the model returns the unchanged marker', function () {
    $original = longLegalText();
    $before = formWithLongText($original);

    $after = (new FormChatEditor())->apply($before, [
        ['action' => 'update', 'ref' => 'b1', 'block' => textContentBlock(FormChatEditPrompt::UNCHANGED_MARKER)],
    ]);

    expect($after['properties'][0]['content'])->toBe($original);
});

it('still lets the owner genuinely rewrite a long block', function () {
    $before = formWithLongText(longLegalText());
    $rewritten = '<h2>תנאי תשלום</h2><p>התשלום ייגבה מדי רבעון.</p>';

    $after = (new FormChatEditor())->apply($before, [
        ['action' => 'update', 'ref' => 'b1', 'block' => textContentBlock($rewritten)],
    ]);

    expect($after['properties'][0]['content'])->toBe($rewritten);
});

it('keeps a long help text the model was shown abridged', function () {
    $help = str_repeat('הסבר ארוך במיוחד על אופן מילוי השדה. ', 300);
    $before = [
        ['id' => '11111111-1111-4111-8111-111111111111', 'type' => 'text', 'name' => 'שם מלא', 'help' => $help],
    ];

    $abridged = FormChatEditPrompt::readableSettings($before[0], 400)['help'];

    $after = (new FormChatEditor())->apply($before, [
        ['action' => 'update', 'ref' => 'b1', 'block' => [
            'type' => 'text',
            'core' => [
                'ref' => 'b1', 'name' => 'שם מלא', 'help' => $abridged, 'hidden' => null,
                'required' => true, 'placeholder' => null, 'width' => null,
                'disabled' => null, 'prefill' => null, 'help_position' => null,
            ],
            'multi_lines' => false, 'generates_uuid' => false, 'max_char_limit' => 500,
            'hide_field_name' => false, 'show_char_limit' => false, 'secret_input' => false,
            'generates_auto_increment_id' => false,
        ]],
    ]);

    expect($after['properties'][0]['help'])->toBe($help);
});

it('sends a block of several paragraphs to the model whole', function () {
    // The reason the guard above is a backstop rather than the fix: a form's
    // real terms of service now fit in the listing, so the model reads what it
    // is editing instead of an abridgement of it.
    $terms = longLegalText(2_000);

    $settings = FormChatEditPrompt::readableSettings(
        ['type' => 'nf-text', 'name' => 'תנאי השירות', 'content' => $terms, 'align' => 'right']
    );

    expect($settings['content'])->toBe($terms);
});

it('keeps every option when the model copies back an abridged choice list', function () {
    // The listing abridges option lists as well as text. A choice block copied
    // back from it therefore arrives holding the visible options plus an
    // overflow label, and saving that verbatim deletes the rest — the same
    // destruction as the text case, on a country or currency picker.
    $options = [];
    for ($i = 0; $i < FormChatEditPrompt::MAX_LISTED_OPTIONS + 40; $i++) {
        $options[] = ['name' => 'מדינה ' . $i, 'id' => (string) $i];
    }

    $existing = [[
        'id' => '33333333-3333-4333-8333-333333333333',
        'type' => 'select',
        'name' => 'מדינה',
        'select' => ['options' => $options],
    ]];

    // What the model gives back: the options it could see, plus the overflow
    // label it read as just another entry, reshaped into the schema the
    // response requires.
    $echoed = FormChatEditPrompt::readableSettings($existing[0])['select']['options'];

    $result = (new FormChatEditor())->apply($existing, [
        [
            'action' => 'update',
            'ref' => 'b1',
            'block' => [
                'type' => 'select',
                'core' => ['ref' => 'b1', 'name' => 'מדינת מגורים'],
                'select' => ['options' => $echoed],
            ],
        ],
    ]);

    expect($result['properties'][0]['select']['options'])->toHaveCount(count($options))
        ->and($result['properties'][0]['name'])->toBe('מדינת מגורים');
});

it('never adds a block whose name is our own marker, or none at all', function () {
    // `⟪=⟫` means "keep what is already there". On an `add` there is nothing
    // there, so restoring it has nothing to restore. Dropping the key instead
    // hands the editor a block with no name, which `CorePropertyValidator`
    // rejects on save — a 422 at a positional index, blocking every other
    // edit from the same turn.
    $after = (new FormChatEditor())->apply([], [
        [
            'action' => 'add',
            'after_ref' => null,
            'block' => [
                'type' => 'nf-text',
                'core' => ['ref' => 'n1', 'name' => '⟪=⟫'],
                'content' => '⟪=⟫',
            ],
        ],
    ]);

    // Refused outright rather than added half-built: a block with no name is
    // rejected by the save endpoint at a positional index, which blocks every
    // other edit from the same turn.
    expect($after['properties'])->toBe([])
        ->and(array_column($after['changes'], 'type'))->toBe(['refused']);
});

it('keeps the renames the model made to an abridged option list', function () {
    // A long list is shown with one `⟪…⟫+N` label standing in for the rest. A
    // model that renames the options it *was* shown returns those renames next
    // to that marker. Reverting the whole setting throws the renames away and
    // still reports the update as applied — an owner translating 260 options is
    // told it worked and nothing changed.
    $id = 'aaaaaaaa-1111-4111-8111-111111111111';
    $before = [[
        'id' => $id,
        'type' => 'select',
        'name' => 'עיר',
        'select' => ['options' => array_map(
            fn ($i) => ['id' => "o$i", 'name' => "Option $i"],
            range(1, 5)
        )],
    ]];

    $after = (new FormChatEditor())->apply($before, [
        ['action' => 'update', 'ref' => 'b1', 'block' => [
            'type' => 'select',
            'core' => ['ref' => 'b1', 'name' => 'עיר'],
            'select' => ['options' => [
                ['id' => 'o1', 'name' => 'תל אביב'],
                ['id' => 'o2', 'name' => 'חיפה'],
                ['id' => 'o3', 'name' => '⟪…⟫+255'],
            ]],
        ]],
    ]);

    $names = array_column($after['properties'][0]['select']['options'], 'name');

    expect($names)->toContain('תל אביב')
        ->and($names)->toContain('חיפה')
        // and the ones it was never shown are still there
        ->and($names)->toContain('Option 4')
        ->and($names)->toContain('Option 5')
        ->and($names)->not->toContain('⟪…⟫+255');
});
