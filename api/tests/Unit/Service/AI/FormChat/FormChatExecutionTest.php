<?php

use App\Service\AI\FormChat\FormChatEditor;
use App\Service\AI\FormChat\FormChatNumbering;
use App\Service\AI\FormChat\FormChatResult;
use App\Service\AI\Prompts\Form\GeneratedFormCapabilities;

function executionField(array $overrides = []): array
{
    return array_replace([
        'id' => 'legacy-field-id',
        'type' => 'text',
        'name' => 'Employee',
        'required' => true,
        'placeholder' => 'Full name',
        'multi_lines' => false,
    ], $overrides);
}

function executionUpdate(array $settings, string $ref = 'b1', string $type = 'text'): array
{
    return [
        'action' => 'update',
        'ref' => $ref,
        'changed_keys' => array_keys($settings),
        'block' => array_replace(['type' => $type], $settings),
    ];
}

it('preserves legacy identities and every undeclared setting on a partial update', function () {
    $before = executionField(['custom_setting' => ['stable' => true]]);
    $operation = executionUpdate(['name' => 'Full employee name']);
    $operation['block']['required'] = false;
    $operation['block']['placeholder'] = null;
    $result = (new FormChatEditor())->apply([$before], [$operation]);

    expect($result['properties'])->toEqual([array_replace($before, ['name' => 'Full employee name'])])
        ->and($result['outcomes'][0])->toMatchArray([
            'status' => 'applied', 'id' => 'legacy-field-id', 'changed_keys' => ['name'],
        ]);
});

it('does not invent a change receipt for an identical update', function () {
    $before = executionField();
    $result = (new FormChatEditor())->apply([$before], [executionUpdate(['name' => $before['name']])]);

    expect($result['properties'])->toBe([$before])
        ->and($result['changes'])->toBe([])
        ->and($result['outcomes'][0]['status'])->toBe('no_change');
});

it('does not count clearing an already-null setting as a behavioral change', function () {
    $before = executionField(['placeholder' => null]);
    $result = (new FormChatEditor())->apply([$before], [executionUpdate(['placeholder' => null])]);

    expect($result['properties'])->toBe([$before])
        ->and($result['changes'])->toBe([])
        ->and($result['outcomes'][0]['status'])->toBe('no_change');
});

it('reports rejected operations alongside successful work instead of claiming everything worked', function () {
    $result = (new FormChatEditor())->apply([executionField()], [
        executionUpdate(['name' => 'New name']),
        ['action' => 'delete', 'ref' => 'missing'],
    ]);
    $execution = FormChatResult::execution($result['outcomes'], true, false, 'edit');

    expect($execution['status'])->toBe('partial')
        ->and($execution['counts'])->toBe(['applied' => 1, 'no_change' => 0, 'rejected' => 1])
        ->and($execution['reason_codes'])->toBe(['unknown_ref'])
        ->and($execution['persistence'])->toBe('not_observed');
});

it('rejects duplicate updates instead of applying the last payload twice', function () {
    $before = executionField();
    $result = (new FormChatEditor())->apply([$before], [
        executionUpdate(['name' => 'First']),
        executionUpdate(['required' => false]),
    ]);

    expect($result['properties'])->toBe([$before])
        ->and(array_column($result['outcomes'], 'reason'))->toBe(['conflicting_operations', 'conflicting_operations']);
});

it('rejects malformed operations and undeclared settings without changing anything', function () {
    $result = (new FormChatEditor())->apply([executionField()], [
        'not-an-operation',
        ['action' => 'send_email'],
        executionUpdate(['not_a_setting' => true]),
    ]);

    expect($result['changes'])->toBe([])
        ->and(array_column($result['outcomes'], 'status'))->toBe(['rejected', 'rejected', 'rejected'])
        ->and(array_column($result['outcomes'], 'reason'))->toBe(['invalid_operation', 'invalid_operation', 'invalid_setting']);
});

it('does not claim a requested setting survived when sanitization undid it', function () {
    $before = executionField(['type' => 'number', 'min_value' => 0, 'max_value' => 20]);
    $result = (new FormChatEditor())->apply([$before], [
        executionUpdate(['min_value' => 40], type: 'number'),
    ]);

    expect($result['properties'])->toBe([$before])
        ->and($result['outcomes'][0]['status'])->toBe('rejected')
        ->and($result['outcomes'][0]['reason'])->toBe('setting_not_applied');
});

it('keeps real numeric bounds instead of writing unused min and max keys', function () {
    $before = executionField(['type' => 'number']);
    $result = (new FormChatEditor())->apply([$before], [
        executionUpdate(['min_value' => 0, 'max_value' => 31], type: 'number'),
    ]);

    expect($result['properties'][0])->toMatchArray(['min_value' => 0, 'max_value' => 31])
        ->and($result['outcomes'][0]['changed_keys'])->toBe(['min_value', 'max_value']);
});

it('requires explicitly disabling an incompatible setting when enabling another', function (string $type, string $existingFlag, string $requestedFlag, mixed $enabled) {
    $before = ['id' => 'details', 'type' => $type, 'name' => 'Details', $existingFlag => $enabled];
    $result = (new FormChatEditor())->apply([$before], [
        executionUpdate([$requestedFlag => true], type: $type),
    ]);

    expect($result['properties'])->toBe([$before])
        ->and($result['changes'])->toBe([])
        ->and($result['outcomes'][0])->toMatchArray(['status' => 'rejected', 'reason' => 'invalid_setting']);
})->with([
    ['text', 'multi_lines', 'secret_input'],
    ['text', 'generates_auto_increment_id', 'generates_uuid'],
    ['date', 'date_range', 'time_only'],
])->with([true, 1, '1', '0']);

it('preserves genuinely disabled legacy flags during a compatible update', function (mixed $disabled) {
    $before = executionField(['multi_lines' => $disabled]);
    $result = (new FormChatEditor())->apply([$before], [
        executionUpdate(['secret_input' => true]),
    ]);

    expect($result['properties'][0])->toBe(array_replace($before, ['secret_input' => true]))
        ->and($result['outcomes'][0]['status'])->toBe('applied');
})->with([false, 0]);

it('accepts an explicit compatible transition between exclusive settings', function (string $type, string $existingFlag, string $requestedFlag) {
    $before = ['id' => 'details', 'type' => $type, 'name' => 'Details', $existingFlag => true];
    $result = (new FormChatEditor())->apply([$before], [
        executionUpdate([$existingFlag => false, $requestedFlag => true], type: $type),
    ]);

    expect($result['properties'][0])->toMatchArray([$existingFlag => false, $requestedFlag => true])
        ->and($result['outcomes'][0]['status'])->toBe('applied');
})->with([
    ['text', 'multi_lines', 'secret_input'],
    ['text', 'generates_auto_increment_id', 'generates_uuid'],
    ['date', 'date_range', 'time_only'],
]);

it('can explicitly disable a paid flag after its capability becomes unavailable', function (string $flag, string $feature) {
    $before = executionField([$flag => true]);
    $result = (new FormChatEditor())->apply([$before], [
        executionUpdate([$flag => false]),
    ], [GeneratedFormCapabilities::PARAM_KEY => [$feature => false]]);

    expect($result['properties'][0])->toBe(array_replace($before, [$flag => false]))
        ->and($result['outcomes'][0]['status'])->toBe('applied')
        ->and($result['outcomes'][0]['changed_keys'])->toBe([$flag]);
})->with([
    ['secret_input', 'secret_input'],
    ['generates_uuid', 'generated_ids'],
    ['generates_auto_increment_id', 'generated_ids'],
]);

it('refuses to update numbering format on an existing auto-number field', function () {
    $before = executionField([
        'generates_auto_increment_id' => true,
        'auto_increment_prefix' => '2027-',
        'auto_increment_min_digits' => 4,
    ]);
    $result = (new FormChatEditor())->apply([$before], [
        executionUpdate(['auto_increment_prefix' => '2028-', 'auto_increment_min_digits' => 4]),
    ]);

    expect($result['properties'])->toBe([$before])
        ->and($result['outcomes'][0])->toMatchArray([
            'status' => 'rejected',
            'reason' => 'numbering_requires_confirmation',
        ]);
});

it('builds a numbering confirmation for an auto-number field', function () {
    $properties = [executionField([
        'id' => 'receipt',
        'name' => 'מספר קבלה',
        'generates_auto_increment_id' => true,
    ])];

    $result = FormChatNumbering::propose([[
        'action' => 'set_numbering',
        'next' => 1044,
        'fields' => [['ref' => 'b1', 'prefix' => '2028-', 'min_digits' => 4]],
    ]], [GeneratedFormCapabilities::PARAM_KEY => ['generated_ids' => true]], $properties, ['b1' => 'receipt'], null);

    expect($result['outcomes'])->toBe([])
        ->and($result['proposals'][0])->toMatchArray([
            'action' => 'set_numbering',
            'next' => 1044,
            'fields' => [[
                'ref' => 'b1',
                'id' => 'receipt',
                'name' => 'מספר קבלה',
                'prefix' => '2028-',
                'min_digits' => 4,
                'next_value' => '2028-1044',
            ]],
        ]);
});

it('refuses numbering requests when generated ids are unavailable', function () {
    $properties = [executionField(['id' => 'receipt', 'generates_auto_increment_id' => true])];
    $result = FormChatNumbering::propose([[
        'action' => 'set_numbering',
        'next' => 1044,
        'fields' => [],
    ]], [GeneratedFormCapabilities::PARAM_KEY => ['generated_ids' => false]], $properties, ['b1' => 'receipt'], null);

    expect($result['proposals'])->toBe([])
        ->and($result['outcomes'][0])->toMatchArray([
            'status' => 'rejected',
            'reason' => 'capability_unavailable',
        ]);
});

it('refuses numbering requests for refs that are not auto-number fields', function () {
    $properties = [executionField(['id' => 'name'])];
    $result = FormChatNumbering::propose([[
        'action' => 'set_numbering',
        'next' => 1044,
        'fields' => [['ref' => 'b1', 'prefix' => null, 'min_digits' => null]],
    ]], [GeneratedFormCapabilities::PARAM_KEY => ['generated_ids' => true]], $properties, ['b1' => 'name'], null);

    expect($result['proposals'])->toBe([])
        ->and($result['outcomes'][0])->toMatchArray([
            'status' => 'rejected',
            'reason' => 'numbering_unknown_field',
        ]);
});

it('refuses invalid numbering values', function (array $operation) {
    $properties = [executionField(['id' => 'receipt', 'generates_auto_increment_id' => true])];
    $result = FormChatNumbering::propose([array_replace([
        'action' => 'set_numbering',
        'next' => 1044,
        'fields' => [['ref' => 'b1', 'prefix' => '2028-', 'min_digits' => 4]],
    ], $operation)], [GeneratedFormCapabilities::PARAM_KEY => ['generated_ids' => true]], $properties, ['b1' => 'receipt'], null);

    expect($result['proposals'])->toBe([])
        ->and($result['outcomes'][0])->toMatchArray([
            'status' => 'rejected',
            'reason' => 'numbering_invalid_value',
        ]);
})->with([
    'next' => [['next' => 0]],
    'prefix' => [['fields' => [['ref' => 'b1', 'prefix' => '2028@', 'min_digits' => 4]]]],
    'min digits' => [['fields' => [['ref' => 'b1', 'prefix' => '2028-', 'min_digits' => 11]]]],
]);

it('allows numbering format on a field newly switched to auto-number in the same turn', function () {
    $before = executionField();
    $result = (new FormChatEditor())->apply([$before], [
        executionUpdate([
            'generates_auto_increment_id' => true,
            'auto_increment_prefix' => '2028-',
            'auto_increment_min_digits' => 4,
        ]),
    ], [GeneratedFormCapabilities::PARAM_KEY => ['generated_ids' => true]]);

    expect($result['outcomes'][0]['status'])->toBe('applied')
        ->and($result['properties'][0])->toMatchArray([
            'generates_auto_increment_id' => true,
            'auto_increment_prefix' => '2028-',
            'auto_increment_min_digits' => 4,
        ]);
});

it('retains move receipts for numeric-string field identities', function () {
    $before = [executionField(['id' => '1']), executionField(['id' => '2'])];
    $result = (new FormChatEditor())->apply($before, [
        ['action' => 'move', 'ref' => 'b2', 'after_ref' => null],
    ]);

    expect(array_column($result['properties'], 'id'))->toBe(['2', '1'])
        ->and($result['outcomes'][0]['status'])->toBe('applied')
        ->and($result['changes'])->toHaveCount(1)
        ->and($result['changes'][0])->toMatchArray(['type' => 'moved', 'id' => '2']);
});

it('does not let focused-mode defaults override an explicit dropdown', function () {
    $before = executionField([
        'type' => 'select', 'without_dropdown' => true, 'use_focused_selector' => true,
        'select' => ['options' => [['id' => 'jan', 'name' => 'January'], ['id' => 'feb', 'name' => 'February']]],
    ]);
    $result = (new FormChatEditor())->apply([$before], [
        executionUpdate(['without_dropdown' => false, 'use_focused_selector' => false], type: 'select'),
    ], ['presentation_style' => 'focused']);

    expect($result['properties'][0]['without_dropdown'])->toBeFalse()
        ->and($result['properties'][0]['use_focused_selector'])->toBeFalse()
        ->and($result['properties'][0]['select'])->toBe($before['select'])
        ->and($result['outcomes'][0]['status'])->toBe('applied');
});

it('rejects option edits that make a preserved minimum impossible to satisfy', function (mixed $minimum) {
    $before = [
        'id' => 'choices', 'type' => 'multi_select', 'name' => 'Choices', 'required' => true,
        'min_selection' => $minimum,
        'multi_select' => ['options' => [
            ['id' => 'a', 'name' => 'A'], ['id' => 'b', 'name' => 'B'], ['id' => 'c', 'name' => 'C'],
        ]],
    ];
    $result = (new FormChatEditor())->apply([$before], [
        executionUpdate(['multi_select' => ['options' => array_slice($before['multi_select']['options'], 0, 2)]], type: 'multi_select'),
    ]);

    expect($result['properties'])->toBe([$before])
        ->and($result['changes'])->toBe([])
        ->and($result['outcomes'][0])->toMatchArray(['status' => 'rejected', 'reason' => 'invalid_selection_limits']);
})->with([3, '3']);

it('rejects a maximum edit that conflicts with a preserved minimum', function () {
    $before = [
        'id' => 'choices', 'type' => 'multi_select', 'name' => 'Choices',
        'min_selection' => 2, 'max_selection' => 3,
        'multi_select' => ['options' => [
            ['id' => 'a', 'name' => 'A'], ['id' => 'b', 'name' => 'B'], ['id' => 'c', 'name' => 'C'],
        ]],
    ];
    $result = (new FormChatEditor())->apply([$before], [
        executionUpdate(['max_selection' => 1], type: 'multi_select'),
    ]);

    expect($result['properties'])->toBe([$before])
        ->and($result['outcomes'][0]['reason'])->toBe('invalid_selection_limits');
});

it('allows an option edit when the minimum is explicitly adjusted with it', function () {
    $before = [
        'id' => 'choices', 'type' => 'multi_select', 'name' => 'Choices',
        'min_selection' => 3, 'max_selection' => 3,
        'multi_select' => ['options' => [
            ['id' => 'a', 'name' => 'A'], ['id' => 'b', 'name' => 'B'], ['id' => 'c', 'name' => 'C'],
        ]],
    ];
    $options = array_slice($before['multi_select']['options'], 0, 2);
    $result = (new FormChatEditor())->apply([$before], [
        executionUpdate(['multi_select' => ['options' => $options], 'min_selection' => 2], type: 'multi_select'),
    ]);

    expect($result['properties'][0])->toMatchArray([
        'multi_select' => ['options' => $options], 'min_selection' => 2, 'max_selection' => 3,
    ])->and($result['outcomes'][0]['status'])->toBe('applied');
});

it('does not reject unlisted answers but prevents removing the ability to meet the minimum', function (string $flag) {
    $before = [
        'id' => 'choices', 'type' => 'multi_select', 'name' => 'Choices',
        $flag => true, 'min_selection' => 3,
        'multi_select' => ['options' => [['id' => 'a', 'name' => 'A'], ['id' => 'b', 'name' => 'B']]],
    ];
    $renamed = (new FormChatEditor())->apply([$before], [
        executionUpdate(['name' => 'Updated choices'], type: 'multi_select'),
    ]);
    $disabled = (new FormChatEditor())->apply([$before], [
        executionUpdate([$flag => false], type: 'multi_select'),
    ]);

    expect($renamed['outcomes'][0]['status'])->toBe('applied')
        ->and($renamed['properties'][0]['min_selection'])->toBe(3)
        ->and($disabled['properties'])->toBe([$before])
        ->and($disabled['outcomes'][0]['reason'])->toBe('invalid_selection_limits');
})->with(['allow_other', 'allow_creation']);

it('does not count free-entry flags that the rendered choice control cannot use', function (array $settings, array $params) {
    $before = array_replace([
        'id' => 'choices', 'type' => 'multi_select', 'name' => 'Choices', 'min_selection' => 3,
        'multi_select' => ['options' => [
            ['id' => 'a', 'name' => 'A'], ['id' => 'b', 'name' => 'B'], ['id' => 'c', 'name' => 'C'],
        ]],
    ], $settings);
    $result = (new FormChatEditor())->apply([$before], [
        executionUpdate(['multi_select' => ['options' => array_slice($before['multi_select']['options'], 0, 2)]], type: 'multi_select'),
    ], $params);

    expect($result['properties'])->toBe([$before])
        ->and($result['outcomes'][0]['reason'])->toBe('invalid_selection_limits');
})->with([
    [['allow_creation' => true, 'without_dropdown' => true], ['presentation_style' => 'classic']],
    [['allow_creation' => true], ['presentation_style' => 'focused']],
    [['allow_creation' => true, 'option_display_mode' => 'text_and_image'], ['presentation_style' => 'classic']],
    [['allow_other' => true, 'option_display_mode' => 'image_only'], ['presentation_style' => 'classic']],
]);

it('keeps real dropdown creation available when the focused selector is explicitly disabled', function () {
    $before = [
        'id' => 'choices', 'type' => 'multi_select', 'name' => 'Choices', 'min_selection' => 3,
        'allow_creation' => true, 'use_focused_selector' => false, 'without_dropdown' => false,
        'multi_select' => ['options' => [
            ['id' => 'a', 'name' => 'A'], ['id' => 'b', 'name' => 'B'], ['id' => 'c', 'name' => 'C'],
        ]],
    ];
    $result = (new FormChatEditor())->apply([$before], [
        executionUpdate(['multi_select' => ['options' => array_slice($before['multi_select']['options'], 0, 2)]], type: 'multi_select'),
    ], ['presentation_style' => 'focused']);

    expect($result['properties'][0]['min_selection'])->toBe(3)
        ->and($result['properties'][0]['multi_select']['options'])->toHaveCount(2)
        ->and($result['outcomes'][0]['status'])->toBe('applied');
});

it('turns a reporting date into an actual twelve-month dropdown without replacing the field identity', function () {
    $months = array_map(static fn (int $month): array => ['id' => 'month-' . $month, 'name' => 'Month ' . $month], range(1, 12));
    $result = (new FormChatEditor())->apply([
        executionField(['type' => 'date', 'prefill_today' => true]),
    ], [
        executionUpdate([
            'type' => 'select', 'name' => 'Reporting month', 'required' => true,
            'select' => ['options' => $months], 'without_dropdown' => false, 'use_focused_selector' => false,
        ], type: 'select'),
    ]);

    expect($result['properties'][0])->toMatchArray([
        'id' => 'legacy-field-id', 'type' => 'select', 'without_dropdown' => false,
        'select' => ['options' => $months],
    ])->not->toHaveKey('prefill_today')
        ->and($result['outcomes'][0]['status'])->toBe('applied');
});

it('preserves common settings that were not declared during a type conversion', function () {
    $before = executionField(['type' => 'date', 'prefill_today' => true, 'disabled' => true]);
    $operation = executionUpdate([
        'type' => 'select', 'select' => ['options' => [['id' => 'jan', 'name' => 'January']]],
        'without_dropdown' => false,
    ], type: 'select');
    $operation['block']['required'] = false;
    $operation['block']['disabled'] = false;
    $result = (new FormChatEditor())->apply([$before], [$operation]);

    expect($result['properties'][0])->toMatchArray([
        'type' => 'select', 'required' => true, 'disabled' => true, 'name' => $before['name'],
    ])->not->toHaveKey('prefill_today')
        ->and($result['outcomes'][0]['status'])->toBe('applied');
});

it('refuses to add a computed field with no actual calculation', function () {
    $result = (new FormChatEditor())->apply([], [[
        'action' => 'add', 'after_ref' => null,
        'block' => ['type' => 'computed', 'name' => 'Total', 'formula' => ''],
    ]]);

    expect($result['properties'])->toBe([])
        ->and($result['outcomes'][0]['reason'])->toBe('invalid_formula');
});

it('rejects a new repeater when the current workspace cannot save it', function () {
    $result = (new FormChatEditor())->apply([], [[
        'action' => 'add', 'after_ref' => null,
        'block' => ['type' => 'repeater', 'name' => 'Days', 'repeater' => ['fields' => [['type' => 'date', 'name' => 'Date']]]],
    ]], [GeneratedFormCapabilities::PARAM_KEY => ['repeatable_groups' => false]]);

    expect($result['properties'])->toBe([])
        ->and($result['outcomes'][0]['reason'])->toBe('unsupported_type');
});

it('preserves grandfathered repeater child identities while editing its label', function () {
    $before = [
        'id' => 'group', 'type' => 'repeater', 'name' => 'Days',
        'repeater' => ['fields' => [['id' => 'child', 'type' => 'date', 'name' => 'Date']]],
    ];
    $result = (new FormChatEditor())->apply([$before], [
        executionUpdate(['name' => 'Vacation dates'], type: 'repeater'),
    ], [GeneratedFormCapabilities::PARAM_KEY => ['repeatable_groups' => false]]);

    expect($result['properties'])->toBe([array_replace($before, ['name' => 'Vacation dates'])])
        ->and($result['outcomes'][0]['status'])->toBe('applied');
});

it('refuses nested repeater replacements instead of silently orphaning child answers', function () {
    $before = [
        'id' => 'group', 'type' => 'repeater', 'name' => 'Days',
        'repeater' => ['fields' => [['id' => 'child', 'type' => 'date', 'name' => 'Date']]],
    ];
    $result = (new FormChatEditor())->apply([$before], [
        executionUpdate(['repeater' => ['fields' => [['type' => 'text', 'name' => 'Reason']]]], type: 'repeater'),
    ]);

    expect($result['properties'])->toBe([$before])
        ->and($result['outcomes'][0]['reason'])->toBe('unsupported_nested_edit');
});

it('rejects over-limit mutations before delivering an unsaveable form', function () {
    $result = (new FormChatEditor())->apply([executionField()], [[
        'action' => 'add', 'after_ref' => null, 'block' => ['type' => 'date', 'name' => 'Date'],
    ]], ['field_limit' => 1]);

    expect($result['properties'])->toBe([executionField()])
        ->and($result['changes'])->toBe([])
        ->and($result['outcomes'][0]['reason'])->toBe('field_limit');
});

it('lets a live form already over the limit be edited and trimmed, but not grown', function () {
    $fields = array_map(fn (int $n) => array_replace(executionField(), ['id' => "f{$n}", 'name' => "Q{$n}"]), range(1, 3));
    $editor = new FormChatEditor();

    $trimmed = $editor->apply($fields, [['action' => 'delete', 'ref' => 'b3']], ['field_limit' => 1]);
    $grown = $editor->apply($fields, [[
        'action' => 'add', 'after_ref' => null, 'block' => ['type' => 'date', 'name' => 'Date'],
    ]], ['field_limit' => 1]);
    $draft = $editor->apply($fields, [[
        'action' => 'add', 'after_ref' => null, 'block' => ['type' => 'date', 'name' => 'Date'],
    ]], ['field_limit' => 1, 'form_is_draft' => true]);

    expect(count($trimmed['properties']))->toBe(2)
        ->and($grown['properties'])->toBe($fields)
        ->and($grown['outcomes'][0]['reason'])->toBe('field_limit')
        ->and(count($draft['properties']))->toBe(4);
});

it('treats self-moves and a pair of cancelling moves as no changes', function () {
    $before = [executionField(), executionField(['id' => 'second'])];
    $result = (new FormChatEditor())->apply($before, [
        ['action' => 'move', 'ref' => 'b1', 'after_ref' => 'b1'],
        ['action' => 'move', 'ref' => 'b1', 'after_ref' => 'b2'],
        ['action' => 'move', 'ref' => 'b1', 'after_ref' => null],
    ]);

    expect($result['properties'])->toBe($before)
        ->and($result['changes'])->toBe([])
        ->and(array_column($result['outcomes'], 'status'))->toBe(['no_change', 'no_change', 'no_change']);
});

it('can explicitly clear existing conditional logic without changing the static field settings', function () {
    $before = executionField(['logic' => ['conditions' => [], 'actions' => ['hide-block']]]);
    $result = (new FormChatEditor())->apply([$before], [['action' => 'clear_logic', 'ref' => 'b1']]);
    unset($before['logic']);

    expect($result['properties'])->toBe([$before])
        ->and($result['changes'][0]['type'])->toBe('logic')
        ->and($result['outcomes'][0]['status'])->toBe('applied');
});

it('keeps clear-logic operations subject to the owner lock', function () {
    $before = executionField(['ai_locked' => true, 'logic' => ['conditions' => [], 'actions' => ['hide-block']]]);
    $result = (new FormChatEditor())->apply([$before], [['action' => 'clear_logic', 'ref' => 'b1']]);

    expect($result['properties'])->toBe([$before])
        ->and($result['outcomes'][0]['reason'])->toBe('locked');
});

function executionLogicRule(array $children): array
{
    return [
        'ref' => 'b2', 'actions' => ['hide-block'],
        'conditions' => ['operatorIdentifier' => 'and', 'children' => $children],
    ];
}

function executionLogicCondition(string $operator = 'is_not_empty'): array
{
    return ['value' => [
        'property_meta' => ['id' => 'b1', 'type' => 'text'],
        'operator' => $operator, 'value' => true,
    ]];
}

it('rejects an entire conditional rule when sanitization would drop only part of its condition', function () {
    $before = [executionField(), executionField(['id' => 'details'])];
    $result = (new FormChatEditor())->applyLogic($before, [
        executionLogicRule([executionLogicCondition(), executionLogicCondition('not_a_real_operator')]),
    ]);

    expect($result['properties'])->toBe($before)
        ->and($result['changes'])->toBe([])
        ->and($result['outcomes'][0]['reason'])->toBe('invalid_logic');
});

it('does not overwrite one rule with another for the same block in the same turn', function () {
    $before = [executionField(), executionField(['id' => 'details'])];
    $rule = executionLogicRule([executionLogicCondition()]);
    $result = (new FormChatEditor())->applyLogic($before, [$rule, $rule]);

    expect($result['properties'])->toBe($before)
        ->and(array_column($result['outcomes'], 'reason'))->toBe(['conflicting_operations', 'conflicting_operations']);
});

it('ignores regenerated condition identifiers when checking for a real logic change', function () {
    $before = [executionField(), executionField(['id' => 'details'])];
    $rule = executionLogicRule([executionLogicCondition()]);
    $editor = new FormChatEditor();
    $first = $editor->applyLogic($before, [$rule]);
    $second = $editor->applyLogic($first['properties'], [$rule]);

    expect($first['outcomes'][0]['status'])->toBe('applied')
        ->and($second['properties'])->toBe($first['properties'])
        ->and($second['outcomes'][0]['status'])->toBe('no_change')
        ->and($second['changes'])->toBe([]);
});

it('does not restore a cleared rule when a subsequent update touches another setting', function () {
    $before = executionField(['logic' => ['conditions' => [], 'actions' => ['hide-block']]]);
    $result = (new FormChatEditor())->apply([$before], [
        ['action' => 'clear_logic', 'ref' => 'b1'],
        executionUpdate(['name' => 'New name']),
    ]);

    expect($result['properties'][0])->not->toHaveKey('logic')
        ->and($result['properties'][0]['name'])->toBe('New name')
        ->and(array_column($result['outcomes'], 'status'))->toBe(['applied', 'applied']);
});
