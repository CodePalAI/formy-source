<?php

use App\Service\AI\FormChat\FormChatDocumentImport;
use App\Service\AI\FormChat\FormChatEditor;
use App\Service\AI\FormChat\FormChatTurnExecutor;
use App\Service\AI\Prompts\Form\FormChatOperationSchemas;

uses(Tests\TestCase::class);

function importedBlock(string $ref, string $name, array $overrides = []): array
{
    return array_replace_recursive(['type' => 'text', 'core' => ['ref' => $ref, 'name' => $name]], $overrides);
}

function importTurnAnswer(array $operations): array
{
    return [
        'intent' => 'edit', 'summary' => 'מעתיקים את הטופס מהקובץ.', 'answer' => null, 'limitations' => [],
        'needs_conditional_logic' => false, 'operations' => $operations, 'form_title' => null,
        'settings_operations' => [], 'notification_operations' => [], 'form_operations' => [], 'follow_ups' => [],
    ];
}

function existingImportForm(): array
{
    return [
        ['id' => 'name-id', 'type' => 'text', 'name' => 'שם מלא'],
        ['id' => 'phone-id', 'type' => 'phone_number', 'name' => 'טלפון'],
    ];
}

it('reads the import request the chat model returned, and nothing it could not mean', function (mixed $raw, int $files, ?array $expected) {
    expect(FormChatOperationSchemas::documentImport($raw, $files))->toBe($expected);
})->with([
    'nothing asked' => [null, 2, null],
    'no files this turn' => [['attachments' => [1], 'after_ref' => null], 0, null],
    'every file when none named' => [['attachments' => [], 'after_ref' => null], 2, ['attachments' => [1, 2], 'after_ref' => null]],
    'named files, deduplicated, in the order given' => [['attachments' => [2, 1, 2], 'after_ref' => ' b3 '], 3, ['attachments' => [2, 1], 'after_ref' => 'b3']],
    'out-of-range indexes dropped' => [['attachments' => [0, 2, 9], 'after_ref' => ''], 2, ['attachments' => [2], 'after_ref' => null]],
    'only files that do not exist' => [['attachments' => [4], 'after_ref' => null], 2, null],
]);

it('keeps the transcribed questions from reusing refs the turn already uses', function () {
    $taken = FormChatDocumentImport::takenRefs(
        FormChatEditor::mapRefs(existingImportForm()),
        [
            ['action' => 'add', 'after_ref' => null, 'block' => importedBlock('Email Address', 'אימייל')],
            ['action' => 'delete', 'ref' => 'b1'],
        ],
    );

    expect(array_keys($taken))->toBe(['b1', 'b2', 'email_address']);
});

it('adds every transcribed block in order, after the block the answer named', function () {
    $operations = FormChatDocumentImport::operations(
        [importedBlock('q1', 'שאלה 1'), importedBlock('q2', 'שאלה 2')],
        'B1',
        FormChatEditor::mapRefs(existingImportForm()),
    );

    expect($operations)->toHaveCount(2)
        ->and(array_column($operations, 'action'))->toBe(['add', 'add'])
        ->and(array_column($operations, 'after_ref'))->toBe(['B1', 'B1'])
        ->and(array_column($operations, FormChatEditor::IMPORTED))->toBe([true, true])
        ->and($operations[1]['block']['core']['name'])->toBe('שאלה 2');
});

it('places the import after the nearest block that stays when the turn deletes the anchor', function () {
    $form = [...existingImportForm(), ['id' => 'email-id', 'type' => 'email', 'name' => 'אימייל']];
    $place = fn (string $afterRef, array $deleted) => FormChatDocumentImport::operations(
        [importedBlock('q1', 'שאלה 1')],
        $afterRef,
        FormChatEditor::mapRefs($form),
        [],
        array_map(fn (string $ref) => ['action' => 'delete', 'ref' => $ref], $deleted),
    )[0]['after_ref'];

    expect($place('b3', ['b3']))->toBe('b2')
        ->and($place('b3', ['b2', 'b3']))->toBe('b1')
        ->and($place('B2', []))->toBe('B2')
        ->and($place('b2', ['b3']))->toBe('b2')
        ->and($place('b1', ['b1']))->toBeNull()
        ->and($place('b3', ['b1', 'b2', 'b3']))->toBeNull();
});

it('places the import at the end when the anchor names no block in the form', function () {
    $operations = FormChatDocumentImport::operations(
        [importedBlock('q1', 'שאלה 1')],
        'b9',
        FormChatEditor::mapRefs(existingImportForm()),
    );

    expect($operations[0]['after_ref'])->toBeNull();
});

it('takes a setting the plan lacks off a transcribed question instead of refusing the question', function () {
    $operations = FormChatDocumentImport::operations(
        [importedBlock('pin', 'קוד אישי', ['secret_input' => true, 'core' => ['secret_input' => true]])],
        null,
        [],
        ['secret_input'],
    );

    expect($operations[0]['block'])->not->toHaveKey('secret_input')
        ->and($operations[0]['block']['core'])->not->toHaveKey('secret_input')
        ->and($operations[0]['block']['core']['name'])->toBe('קוד אישי');
});

it('names an unnamed form after the document, and leaves a named one alone', function () {
    expect(FormChatDocumentImport::titleFor('טופס קליטת לקוח', 'טופס חדש'))->toBe('טופס קליטת לקוח')
        ->and(FormChatDocumentImport::titleFor('טופס קליטת לקוח', ''))->toBe('טופס קליטת לקוח')
        ->and(FormChatDocumentImport::titleFor('טופס קליטת לקוח', 'Untitled Form'))->toBe('טופס קליטת לקוח')
        ->and(FormChatDocumentImport::titleFor('טופס קליטת לקוח', 'בקשת הצעת מחיר'))->toBeNull()
        ->and(FormChatDocumentImport::titleFor('Customer intake form', 'טופס חדש'))->toBeNull()
        ->and(FormChatDocumentImport::titleFor(null, 'טופס חדש'))->toBeNull();
});

it('says which pages were not read, and why, one sentence per gap', function () {
    config(['services.openai.document_reading.max_pages' => 40]);

    $lines = FormChatDocumentImport::gapLimitations([
        'pages_total' => 70,
        'pages_read' => 37,
        'missing' => [
            ['attachment' => 1, 'name' => 'intake.pdf', 'kind' => 'page', 'from' => 7, 'to' => 9, 'of' => 60, 'reason' => 'failed'],
            ['attachment' => 1, 'name' => 'intake.pdf', 'kind' => 'page', 'from' => 12, 'to' => 12, 'of' => 60, 'reason' => 'failed'],
            ['attachment' => 1, 'name' => 'intake.pdf', 'kind' => 'page', 'from' => 41, 'to' => 60, 'of' => 60, 'reason' => 'page_limit'],
            ['attachment' => 2, 'name' => 'annex.pdf', 'kind' => 'page', 'from' => 1, 'to' => 10, 'of' => 10, 'reason' => 'page_limit'],
            ['attachment' => 3, 'name' => 'scan.png', 'kind' => 'slice', 'from' => 2, 'to' => 3, 'of' => 4, 'reason' => 'failed'],
            ['attachment' => 4, 'name' => 'photo.jpg', 'kind' => 'whole', 'from' => 1, 'to' => 1, 'of' => 1, 'reason' => 'failed'],
        ],
    ]);

    expect($lines)->toBe([
        trans('messages.ai_form_chat.import_missing_pages', ['range' => '7–9', 'name' => 'intake.pdf']),
        trans('messages.ai_form_chat.import_missing_page', ['range' => '12', 'name' => 'intake.pdf']),
        trans('messages.ai_form_chat.import_page_limit', ['range' => '41–60', 'name' => 'intake.pdf', 'of' => 60, 'read' => 40, 'max' => 40]),
        trans('messages.ai_form_chat.import_file_over_page_limit', ['name' => 'annex.pdf', 'max' => 40]),
        trans('messages.ai_form_chat.import_missing_parts', ['range' => '2–3', 'of' => 4, 'name' => 'scan.png']),
        trans('messages.ai_form_chat.import_missing_file', ['name' => 'photo.jpg']),
    ])
        ->and($lines[2])->toContain('41–60')->toContain('40')->toContain('intake.pdf')
        ->and(FormChatDocumentImport::gapLimitations(null))->toBe([]);
});

it('counts the fields the turn leaves against the plan, and only flags an import', function () {
    $operations = [
        ['action' => 'add', 'after_ref' => null, 'block' => importedBlock('q1', 'א'), FormChatEditor::IMPORTED => true],
        ['action' => 'add', 'after_ref' => null, 'block' => importedBlock('q2', 'ב'), FormChatEditor::IMPORTED => true],
        ['action' => 'add', 'after_ref' => null, 'block' => importedBlock('q3', 'ג')],
        // Copied, but not a question: the receipt says how many questions the
        // file gave the form.
        ['action' => 'add', 'after_ref' => null, 'block' => importedBlock('break', 'עמוד', ['type' => 'nf-page-break']), FormChatEditor::IMPORTED => true],
    ];
    $result = [
        'properties' => [
            ...existingImportForm(),
            ['id' => 'a', 'type' => 'text', 'name' => 'א'],
            ['id' => 'b', 'type' => 'text', 'name' => 'ב'],
            ['id' => 'c', 'type' => 'text', 'name' => 'ג'],
            ['id' => 'break', 'type' => 'nf-page-break', 'name' => 'עמוד'],
        ],
        'outcomes' => [
            ['operation_index' => 0, 'action' => 'add', 'status' => 'applied'],
            ['operation_index' => 1, 'action' => 'add', 'status' => 'applied'],
            ['operation_index' => 2, 'action' => 'add', 'status' => 'applied'],
            ['operation_index' => 3, 'action' => 'add', 'status' => 'applied'],
        ],
    ];

    expect(FormChatDocumentImport::receipt($result, existingImportForm(), $operations, 4, ['pages_read' => 3, 'pages_total' => 5, 'missing' => []]))
        ->toBe(['imported' => 2, 'fields' => 5, 'limit' => 4, 'over_limit' => true, 'pages_read' => 3, 'pages_total' => 5])
        ->and(FormChatDocumentImport::receipt($result, existingImportForm(), $operations, null, null))
        ->toMatchArray(['fields' => 5, 'limit' => null, 'over_limit' => false, 'pages_read' => null]);
});

it('does not let one rejected question move the rest of the document out of order', function () {
    $answer = importTurnAnswer(FormChatDocumentImport::operations([
        importedBlock('q1', 'שאלה 1'),
        importedBlock('q2', 'שאלה 2', ['type' => 'hologram']),
        importedBlock('q3', 'שאלה 3'),
        importedBlock('q4', 'שאלה 4'),
    ], 'b1', FormChatEditor::mapRefs(existingImportForm())));

    $result = (new FormChatTurnExecutor())->execute(
        ['title' => 'טופס', 'properties' => existingImportForm()],
        $answer,
        [],
        fn () => [],
    );

    expect(array_column($result['properties'], 'name'))->toBe(['שם מלא', 'שאלה 1', 'שאלה 3', 'שאלה 4', 'טלפון'])
        ->and(array_column($result['outcomes'], 'status'))->toBe(['applied', 'rejected', 'applied', 'applied'])
        ->and($result['outcomes'][1]['reason'])->toBe('unsupported_type');
});

it('drops a transcribed question the form cannot hold instead of the whole import', function () {
    $answer = importTurnAnswer(FormChatDocumentImport::operations([
        importedBlock('q1', 'שאלה 1'),
        importedBlock('q2', 'שאלה 2', ['core' => ['help_position' => 'sideways']]),
        importedBlock('q3', 'שאלה 3'),
    ], null, []));

    $result = (new FormChatTurnExecutor())->execute(
        ['title' => 'טופס', 'properties' => existingImportForm()],
        $answer,
        [],
        fn () => [],
    );

    expect(array_column($result['properties'], 'name'))->toBe(['שם מלא', 'טלפון', 'שאלה 1', 'שאלה 3'])
        ->and(array_column($result['outcomes'], 'status'))->toBe(['applied', 'rejected', 'applied'])
        ->and($result['outcomes'][1]['reason'])->toBe('invalid_block')
        ->and($result['execution']['validation'])->toBe('passed');
});

it('still rolls back a model-written edit the form cannot hold', function () {
    $answer = importTurnAnswer([
        ['action' => 'add', 'after_ref' => null, 'block' => importedBlock('q1', 'שאלה 1')],
        ['action' => 'add', 'after_ref' => null, 'block' => importedBlock('q2', 'שאלה 2', ['core' => ['help_position' => 'sideways']])],
    ]);

    $result = (new FormChatTurnExecutor())->execute(
        ['title' => 'טופס', 'properties' => existingImportForm()],
        $answer,
        [],
        fn () => [],
    );

    expect($result['properties'])->toBeNull()
        ->and(array_column($result['outcomes'], 'reason'))->toBe(['invalid_form', 'invalid_form']);
});

it('never takes a block that a logic rule is on for a transcribed question', function () {
    // Logic outcomes number the rules, not the answer's operations. Rule 0 on
    // the owner's own question shares its index with the first imported one;
    // read as an import, the question would be dropped along with the
    // transcribed one its condition names - silently, with the turn passing.
    $answer = array_replace(importTurnAnswer(FormChatDocumentImport::operations([
        importedBlock('q1', 'שאלה 1'),
        importedBlock('q2', 'שאלה 2', ['core' => ['help_position' => 'sideways']]),
    ], null, [])), ['needs_conditional_logic' => true]);
    $rules = [[
        'ref' => 'b1', 'actions' => ['show-block'],
        'conditions' => [
            'operatorIdentifier' => 'and',
            'children' => [['value' => [
                'property_meta' => ['id' => 'b4', 'type' => 'text'],
                'operator' => 'is_not_empty', 'value' => true,
            ]]],
        ],
    ]];

    $result = (new FormChatTurnExecutor())->execute(
        ['title' => 'טופס', 'properties' => existingImportForm()],
        $answer,
        [],
        fn () => $rules,
    );

    expect($result['properties'])->toBeNull()
        ->and($result['execution']['validation'])->toBe('rejected')
        ->and(array_column($result['changes'], 'name'))->not->toContain('שם מלא');
});

it('counts the transcribed questions, not the logic rules that share their indexes', function () {
    $operations = FormChatDocumentImport::operations([
        importedBlock('q1', 'שאלה 1'),
        importedBlock('q2', 'שאלה 2'),
        importedBlock('q3', 'שאלה 3'),
    ], null, []);
    $condition = [
        'operatorIdentifier' => 'and',
        'children' => [['value' => [
            'property_meta' => ['id' => 'b1', 'type' => 'text'],
            'operator' => 'is_not_empty', 'value' => true,
        ]]],
    ];

    $result = (new FormChatTurnExecutor())->execute(
        ['title' => 'טופס', 'properties' => []],
        array_replace(importTurnAnswer($operations), ['needs_conditional_logic' => true]),
        [],
        fn () => [
            ['ref' => 'b2', 'actions' => ['show-block'], 'conditions' => $condition],
            ['ref' => 'b3', 'actions' => ['show-block'], 'conditions' => $condition],
        ],
    );

    expect(array_count_values(array_column($result['outcomes'], 'action')))->toBe(['add' => 3, 'logic' => 2])
        ->and(array_unique(array_column($result['outcomes'], 'status')))->toBe(['applied'])
        ->and(FormChatDocumentImport::receipt($result, [], $operations, 2, null))
        ->toMatchArray(['imported' => 3, 'fields' => 3, 'over_limit' => true]);
});

it('keeps the blocks a replacement would delete when the file brings nothing in', function (array $imports) {
    app()->setLocale('he');
    $answer = array_replace(importTurnAnswer([
        ['action' => 'delete', 'ref' => 'b1'],
        ['action' => 'update', 'ref' => 'b2', 'changed_keys' => ['name'], 'block' => ['type' => 'phone_number', 'name' => 'טלפון נייד']],
        ...FormChatDocumentImport::operations($imports, null, []),
    ]), [
        'limitations' => [trans('messages.ai_form_chat.import_failed')],
        'document_import' => ['attachments' => [1], 'after_ref' => null],
    ]);

    $result = (new FormChatTurnExecutor())->execute(
        ['title' => 'טופס', 'properties' => existingImportForm()],
        $answer,
        [],
        fn () => [],
    );

    expect(array_column($result['properties'], 'name'))->toBe(['שם מלא', 'טלפון נייד'])
        ->and(array_column($result['outcomes'], 'action'))->toBe(['update'])
        ->and(array_column($result['changes'], 'type'))->not->toContain('removed')
        ->and($result['limitations'])->toBe([
            trans('messages.ai_form_chat.import_kept_blocks'),
            trans('messages.ai_form_chat.import_failed'),
        ])
        ->and($result['execution']['status'])->toBe('partial');
})->with([
    'the file could not be read' => [[]],
    'every question was refused' => [[
        importedBlock('q1', 'שאלה 1', ['type' => 'hologram']),
        importedBlock('q2', 'שאלה 2', ['type' => 'hologram']),
    ]],
]);

it('rolls a replacement back whole when every transcribed question fails validation', function () {
    $answer = array_replace(importTurnAnswer([
        ['action' => 'delete', 'ref' => 'b1'],
        ...FormChatDocumentImport::operations([
            importedBlock('q1', 'שאלה 1', ['core' => ['help_position' => 'sideways']]),
        ], null, []),
    ]), ['document_import' => ['attachments' => [1], 'after_ref' => null]]);

    $result = (new FormChatTurnExecutor())->execute(
        ['title' => 'טופס', 'properties' => existingImportForm()],
        $answer,
        [],
        fn () => [],
    );

    expect($result['properties'])->toBeNull()
        ->and($result['execution']['validation'])->toBe('rejected')
        ->and(array_unique(array_column($result['outcomes'], 'reason')))->toBe(['invalid_form']);
});

it('still carries out a turn\'s deletions when the import lands', function () {
    $answer = array_replace(importTurnAnswer([
        ['action' => 'delete', 'ref' => 'b1'],
        ...FormChatDocumentImport::operations([importedBlock('q1', 'שאלה 1')], null, []),
    ]), ['document_import' => ['attachments' => [1], 'after_ref' => null]]);

    $result = (new FormChatTurnExecutor())->execute(
        ['title' => 'טופס', 'properties' => existingImportForm()],
        $answer,
        [],
        fn () => [],
    );

    expect(array_column($result['properties'], 'name'))->toBe(['טלפון', 'שאלה 1'])
        ->and($result['limitations'])->toBe([]);
});
