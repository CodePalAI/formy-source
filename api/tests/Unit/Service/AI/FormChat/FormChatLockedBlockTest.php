<?php

use App\Service\AI\FormChat\FormChatEditor;
use App\Service\AI\Prompts\Form\FormChatEditPrompt;

/*
|--------------------------------------------------------------------------
| Blocks the owner locked against AI edits
|--------------------------------------------------------------------------
|
| Written from a real request. An owner editing a contract-signing form asked,
| in the plainest terms available to them:
|
|   "אל תשנה שום שדה אחר בטופס. אל תמחק או תשנה את אזור תנאי השירות הקיים.
|    אל תשנה את אזור מדיניות הפרטיות. אל תשנה את החתימה."
|
| Four sentences, all saying the same thing: leave the parts a lawyer read
| alone. They had no way to enforce that beyond asking, and asking is not a
| guarantee — which is why the same message had to ask four times.
|
| A lock is enforced where the operations are applied, not in the prompt. The
| listing marks locked blocks so the model can explain itself, but the block
| survives a model that ignores the marking entirely.
|
*/

function lockedForm(): array
{
    return [
        [
            'id' => '11111111-1111-4111-8111-111111111111',
            'type' => 'nf-text',
            'name' => 'תנאי השירות',
            'content' => '<p>התקשרות זו כפופה להסכם ותנאי השירות המלאים.</p>',
            'ai_locked' => true,
        ],
        [
            'id' => '22222222-2222-4222-8222-222222222222',
            'type' => 'signature',
            'name' => 'חתימה דיגיטלית',
            'ai_locked' => true,
        ],
        [
            'id' => '33333333-3333-4333-8333-333333333333',
            'type' => 'text',
            'name' => 'שם העסק',
        ],
    ];
}

it('refuses to rewrite a locked block', function () {
    $before = lockedForm();

    $after = (new FormChatEditor())->apply($before, [
        [
            'action' => 'update',
            'ref' => 'b1',
            'block' => [
                'type' => 'nf-text',
                'core' => ['ref' => 'b1', 'name' => 'תנאי השירות'],
                'content' => '<p>נוסח אחר לגמרי.</p>',
            ],
        ],
    ]);

    expect($after['properties'][0]['content'])->toBe($before[0]['content']);
});

it('refuses to delete a locked block', function () {
    $after = (new FormChatEditor())->apply(lockedForm(), [
        ['action' => 'delete', 'ref' => 'b2'],
    ]);

    expect($after['properties'])->toHaveCount(3)
        ->and($after['properties'][1]['type'])->toBe('signature');
});

it('refuses to move a locked block', function () {
    // Reordering changes what a document means without altering a character of
    // it: a signature above the declaration it attests to is a different page.
    $after = (new FormChatEditor())->apply(lockedForm(), [
        ['action' => 'move', 'ref' => 'b2', 'after_ref' => null],
    ]);

    expect($after['properties'][0]['name'])->toBe('תנאי השירות')
        ->and($after['properties'][1]['name'])->toBe('חתימה דיגיטלית');
});

it('says a locked block was skipped rather than staying quiet about it', function () {
    // Silence would be the worse failure. An owner who is not told reads the
    // summary, believes the change landed, and finds out when a signed contract
    // comes back — or never.
    $after = (new FormChatEditor())->apply(lockedForm(), [
        ['action' => 'delete', 'ref' => 'b1'],
    ]);

    expect($after['changes'])->toHaveCount(1)
        ->and($after['changes'][0]['type'])->toBe(FormChatEditor::CHANGE_REFUSED)
        ->and($after['changes'][0]['name'])->toBe('תנאי השירות');
});

it('still edits the unlocked blocks in the same turn', function () {
    // A lock protects a block, it does not freeze the form. This is the exact
    // shape of the request that prompted the feature: add something, change
    // nothing else.
    $after = (new FormChatEditor())->apply(lockedForm(), [
        ['action' => 'delete', 'ref' => 'b1'],
        [
            'action' => 'update',
            'ref' => 'b3',
            'block' => [
                'type' => 'text',
                'core' => ['ref' => 'b3', 'name' => 'שם העסק/החברה'],
            ],
        ],
    ]);

    expect($after['properties'])->toHaveCount(3)
        ->and($after['properties'][2]['name'])->toBe('שם העסק/החברה');
});

it('still adds a block next to a locked one', function () {
    $after = (new FormChatEditor())->apply(lockedForm(), [
        [
            'action' => 'add',
            'after_ref' => null,
            'block' => [
                'type' => 'nf-text',
                'core' => ['ref' => 'new1', 'name' => 'תנאים מרכזיים להתקשרות'],
                'content' => '<p>תנאי תשלום</p>',
            ],
        ],
    ]);

    // `after_ref: null` appends, so the new block lands last; what matters is
    // that it landed at all and the locked blocks are untouched beside it.
    expect($after['properties'])->toHaveCount(4)
        ->and($after['properties'][3]['name'])->toBe('תנאים מרכזיים להתקשרות')
        ->and($after['properties'][0]['name'])->toBe('תנאי השירות');
});

it('tells the model which blocks are locked', function () {
    // Enforcement does not need the model's cooperation, but an explanation
    // does: without this the assistant reports a change that was refused.
    $blocks = lockedForm();

    expect(FormChatEditPrompt::lockNotice($blocks[0]))->toContain('LOCKED by the owner')
        ->and(FormChatEditPrompt::lockNotice($blocks[1]))->toContain('do not update, delete or move it')
        // An unlocked block says nothing, so the marking stays meaningful.
        ->and(FormChatEditPrompt::lockNotice($blocks[2]))->toBe('');
});

it('refuses conditional logic aimed at a locked block', function () {
    // The lock has to hold against the logic stage too. `make-it-optional` and
    // `hide-block` on a locked signature produce a contract that submits
    // unsigned — the block is untouched, and the document still changed
    // meaning, which is the whole reason the lock exists.
    $before = lockedForm();

    $after = (new FormChatEditor())->applyLogic($before, [
        [
            'ref' => 'b2',
            'conditions' => [
                'operatorIdentifier' => 'and',
                'children' => [[
                    'identifier' => '33333333-3333-4333-8333-333333333333',
                    'value' => ['operator' => 'equals', 'property_meta' => [
                        'id' => '33333333-3333-4333-8333-333333333333', 'type' => 'text',
                    ], 'value' => 'x'],
                ]],
            ],
            'actions' => ['make-it-optional'],
        ],
    ]);

    expect($after['properties'][1]['logic'] ?? null)->toBe($before[1]['logic'] ?? null);
});

it('refuses a move that reorders the form around a locked block', function () {
    // Guarding only the moved block leaves the same outcome one step away:
    // leave the signature where it is and lift an unlocked block above it.
    $after = (new FormChatEditor())->apply(lockedForm(), [
        ['action' => 'move', 'ref' => 'b3', 'after_ref' => null],
    ]);

    expect(array_column($after['properties'], 'id'))->toBe(array_column(lockedForm(), 'id'));
});
