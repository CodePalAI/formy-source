<?php

use App\Service\AI\FormChat\FormChatFieldSettings;
use App\Service\AI\Prompts\Form\FormFieldSchemas;

/*
 * Folding `set_field_settings` into the updates the editor applies.
 *
 * Every later step reads an outcome's `operation_index` against the answer's
 * own list — the document-import receipt, the locks a personal link asks for
 * — so the fold keeps each operation's position, gaps and all.
 */

function foldSettings(string $ref, array $settings): array
{
    return ['action' => 'set_field_settings', 'ref' => $ref]
        + $settings
        + array_fill_keys(array_keys(FormFieldSchemas::FIELD_SETTINGS), null);
}

$blocksByRef = ['b1' => ['id' => 'a', 'type' => 'text'], 'b2' => ['id' => 'b', 'type' => 'phone_number']];

it('keeps every operation at its own index', function () use ($blocksByRef) {
    $folded = FormChatFieldSettings::foldIntoUpdates([
        ['action' => 'update', 'ref' => 'b1', 'changed_keys' => ['required'], 'block' => ['type' => 'text', 'required' => true]],
        foldSettings('b1', ['input_mask' => '999']),
        ['action' => 'add', 'after_ref' => null, 'block' => ['type' => 'text', 'core' => ['ref' => 'notes', 'name' => 'הערות']]],
        ['action' => 'add', 'after_ref' => null, 'block' => ['type' => 'text', 'core' => ['ref' => 'more', 'name' => 'עוד']]],
    ], $blocksByRef);

    expect(array_keys($folded))->toBe([0, 2, 3])
        ->and($folded[0]['changed_keys'])->toBe(['required', 'input_mask'])
        ->and($folded[0]['block']['input_mask'])->toBe('999')
        ->and($folded[2]['block']['core']['ref'])->toBe('notes');
});

it('merges a second settings operation for the same field into the first', function () use ($blocksByRef) {
    $folded = FormChatFieldSettings::foldIntoUpdates([
        foldSettings('b2', ['remember_on_device' => true]),
        foldSettings('b2', ['allowed_countries' => ['IL']]),
    ], $blocksByRef);

    expect(array_keys($folded))->toBe([0])
        ->and($folded[0])->toBe([
            'action' => 'update',
            'ref' => 'b2',
            'changed_keys' => ['remember_on_device', 'allowed_countries'],
            'block' => ['type' => 'phone_number', 'remember_on_device' => true, 'allowed_countries' => ['IL']],
        ]);
});

it('carries settings into a field the same answer adds', function () use ($blocksByRef) {
    $folded = FormChatFieldSettings::foldIntoUpdates([
        ['action' => 'add', 'after_ref' => null, 'block' => ['type' => 'phone_number', 'core' => ['ref' => 'mobile', 'name' => 'נייד']]],
        foldSettings('mobile', ['allowed_countries' => ['IL']]),
    ], $blocksByRef);

    expect(array_keys($folded))->toBe([0])
        ->and($folded[0]['action'])->toBe('add')
        ->and($folded[0]['block']['allowed_countries'])->toBe(['IL'])
        ->and($folded[0])->not->toHaveKey('changed_keys');
});

it('leaves an answer without settings operations exactly as it was', function () use ($blocksByRef) {
    $operations = [
        3 => ['action' => 'delete', 'ref' => 'b1'],
        7 => ['action' => 'update', 'ref' => 'b2', 'changed_keys' => ['required'], 'block' => ['type' => 'phone_number', 'required' => true]],
    ];

    expect(FormChatFieldSettings::foldIntoUpdates($operations, $blocksByRef))->toBe($operations);
});
