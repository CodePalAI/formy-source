<?php

use App\Service\Forms\RepeaterFieldMoveGuard;

function moveGuardField(string $id, array $extra = []): array
{
    return ['id' => $id, 'name' => $id, 'type' => 'text', ...$extra];
}

function moveGuardGroup(string $id = 'items', array $children = [], array $extra = []): array
{
    return ['id' => $id, 'name' => $id, 'type' => 'repeater', 'repeater' => ['fields' => $children], ...$extra];
}

it('accepts a pure move without rewriting old definitions or answers', function () {
    $source = moveGuardField('source');
    $before = [$source, moveGuardGroup()];
    $after = [moveGuardGroup('items', [$source])];
    $answers = ['source' => 'old answer', 'items' => []];

    expect((new RepeaterFieldMoveGuard())->violations($before, $after))->toBe([])
        ->and($answers)->toBe(['source' => 'old answer', 'items' => []])
        ->and($before[0])->toBe($source);
});

it('rejects named top-level scalar consumers of the moved field', function (array $consumer) {
    $source = moveGuardField('source');
    $errors = (new RepeaterFieldMoveGuard())->violations(
        [$source, moveGuardGroup(), $consumer],
        [moveGuardGroup('items', [$source]), $consumer],
    );

    expect($errors['properties.0.repeater.fields.0'])->toMatchArray([
        'code' => 'scalar_consumer',
        'field' => 'source',
        'consumer' => 'dependent',
    ]);
})->with([
    [moveGuardField('dependent', ['type' => 'computed', 'formula' => '{source} * 2'])],
    [moveGuardField('dependent', ['logic' => ['conditions' => ['value' => [
        'property_meta' => ['id' => 'source', 'type' => 'text'],
        'operator' => 'equals',
        'value' => 'yes',
    ]]]])],
    [moveGuardField('dependent', ['help' => '<span mention-field-id="source">Source</span>'])],
]);

it('checks persisted paused integration mappings and notification templates', function (array $data) {
    $source = moveGuardField('source');
    $errors = (new RepeaterFieldMoveGuard())->violations(
        [$source, moveGuardGroup()],
        [moveGuardGroup('items', [$source])],
        [],
        [['integration_id' => 'email', 'name' => 'Owner notification', 'status' => 'paused', 'data' => $data]],
    );

    expect($errors['properties.0.repeater.fields.0'])->toMatchArray([
        'code' => 'integration_consumer',
        'consumer' => 'Owner notification',
    ]);
})->with([
    [['send_to' => '<span mention-field-id="source">Email</span>']],
    [['subject' => 'Answer: {source}']],
    [['mapping' => ['amount' => ['field_id' => 'source']]]],
    [['field_ids' => ['source']]],
]);

it('ignores Sheets historical ownership without changing it or treating literal comparisons as references', function (string $integrationType) {
    $source = moveGuardField('source');
    $other = moveGuardField('other');
    $integration = [
        'integration_id' => $integrationType,
        'data' => [
            'repeater_field_id' => 'items',
            'columns' => [['id' => 'source'], ['id' => 'retired', 'retired_id' => 'source']],
            'column_ownership' => ['source' => ['field_id' => 'source']],
            'columns_signature' => 'source',
        ],
        'logic' => ['operatorIdentifier' => 'and', 'children' => [['value' => [
            'property_meta' => ['id' => 'other', 'type' => 'text'],
            'operator' => 'equals',
            'value' => 'source',
        ]]]],
        'payload' => ['schema' => ['properties' => [$source], 'removed_properties' => [$source]]],
        'projection' => ['columns' => [['id' => 'source']], 'column_ownership' => ['source' => 1]],
    ];
    $before = $integration;
    $errors = (new RepeaterFieldMoveGuard())->violations(
        [$source, moveGuardGroup(), $other],
        [moveGuardGroup('items', [$source]), $other],
        [],
        [$integration],
    );

    expect($errors)->toBe([])
        ->and($integration)->toBe($before);
})->with(['google_sheets', 'google_sheets_v2']);

it('keeps live Sheets selectors and nested mappings protected', function (string $integrationType, array $data) {
    $source = moveGuardField('source');
    $integration = ['integration_id' => $integrationType, 'name' => 'Budget sheet', 'data' => $data];
    $before = $integration;
    $errors = (new RepeaterFieldMoveGuard())->violations(
        [$source, moveGuardGroup()],
        [moveGuardGroup('items', [$source])],
        [],
        [$integration],
    );

    expect($errors['properties.0.repeater.fields.0'])->toMatchArray([
        'code' => 'integration_consumer', 'consumer' => 'Budget sheet',
    ])->and($integration)->toBe($before);
})->with(['google_sheets', 'google_sheets_v2'])->with([
    'driving group' => [['repeater_field_id' => 'source']],
    'scalar mapping' => [['mapping' => ['amount' => ['field_id' => 'source']]]],
    'nested columns mapping' => [['mapping' => ['columns' => [['id' => 'source']]]]],
    'nested ownership mapping' => [['mapping' => ['column_ownership' => ['source' => 1]]]],
    'nested signature mapping' => [['mapping' => ['columns_signature' => 'source']]],
    'unknown migration mapping' => [['migration' => ['field_id' => 'source']]],
    'unknown payload mapping' => [['payload' => ['field_id' => 'source']]],
]);

it('checks both operands of persisted paused delivery conditions', function (string $integrationType, array $value) {
    $source = moveGuardField('source');
    $other = moveGuardField('other');
    $integration = [
        'integration_id' => $integrationType,
        'name' => 'Conditional delivery',
        'status' => 'inactive',
        'data' => [],
        'logic' => ['operatorIdentifier' => 'and', 'children' => [
            ['operatorIdentifier' => 'or', 'children' => [['value' => $value]]],
        ]],
    ];
    $before = $integration;
    $errors = (new RepeaterFieldMoveGuard())->violations(
        [$source, moveGuardGroup(), $other],
        [moveGuardGroup('items', [$source]), $other],
        [],
        [$integration],
    );

    expect($errors['properties.0.repeater.fields.0'])->toMatchArray([
        'code' => 'integration_consumer', 'consumer' => 'Conditional delivery',
    ])->and($integration)->toBe($before);
})->with(['google_sheets', 'google_sheets_v2', 'email'])->with([
    'left operand' => [[
        'property_meta' => ['id' => 'source', 'type' => 'text'],
        'operator' => 'equals',
        'value' => 'yes',
    ]],
    'field-reference comparison' => [[
        'property_meta' => ['id' => 'other', 'type' => 'text'],
        'operator' => 'equals',
        'value' => ['field_ref' => ['id' => 'source', 'type' => 'text', 'scope' => 'form']],
    ]],
    'mention comparison' => [[
        'property_meta' => ['id' => 'other', 'type' => 'text'],
        'operator' => 'equals',
        'value' => '<span mention-field-id="source">Answer</span>',
    ]],
]);

it('does not exempt other integration data resembling Sheets history', function (string $integrationType) {
    $source = moveGuardField('source');
    $errors = (new RepeaterFieldMoveGuard())->violations(
        [$source, moveGuardGroup()],
        [moveGuardGroup('items', [$source])],
        [],
        [[
            'integration_id' => $integrationType,
            'data' => ['columns' => [['id' => 'source']], 'column_ownership' => ['source' => 1]],
        ]],
    );

    expect($errors['properties.0.repeater.fields.0']['code'])->toBe('integration_consumer');
})->with(['email', 'google_sheets_unknown']);

it('requires explicit condition references to be remapped to the target item', function () {
    $source = moveGuardField('source');
    $dependent = moveGuardField('dependent', ['show_when' => ['version' => 1, 'conditions' => ['value' => [
        'property_meta' => ['id' => 'source', 'type' => 'text', 'scope' => 'form'],
        'operator' => 'equals',
        'value' => 'yes',
    ]]]]);
    $before = [$source, moveGuardGroup('items', [$dependent])];
    $after = [moveGuardGroup('items', [$dependent, $source])];
    $guard = new RepeaterFieldMoveGuard();
    expect($guard->violations($before, $after))->not->toBe([]);

    $after[0]['repeater']['fields'][0]['show_when']['conditions']['value']['property_meta'] = [
        'id' => 'source', 'type' => 'text', 'scope' => 'item', 'repeater_id' => 'items',
    ];
    expect($guard->violations($before, $after))->toBe([]);
});

it('preserves sibling-first formulas in the target and unrelated lists', function () {
    $source = moveGuardField('source', ['type' => 'number']);
    $computed = moveGuardField('negative', ['type' => 'computed', 'formula' => '-{source}']);
    $other = moveGuardGroup('other', [moveGuardField('source'), $computed]);
    $before = [$source, moveGuardGroup('items', [$computed]), $other];
    $after = [moveGuardGroup('items', [$computed, $source]), $other];

    expect((new RepeaterFieldMoveGuard())->violations($before, $after))->toBe([]);
});

it('does not mistake a removed top-level field for a move to an already existing same-id child', function () {
    $source = moveGuardField('source');
    $group = moveGuardGroup('items', [moveGuardField('source')]);
    expect((new RepeaterFieldMoveGuard())->violations([$source, $group], [$group]))->toBe([]);
});

it('allows redo after a saved undo archived the moved child', function () {
    $source = moveGuardField('source');
    $group = moveGuardGroup('items', [], ['repeater' => ['fields' => [], 'removed_fields' => [$source]]]);
    expect((new RepeaterFieldMoveGuard())->violations(
        [$source, $group],
        [moveGuardGroup('items', [$source])],
    ))->toBe([]);
});

it('rejects copying a move into multiple groups', function () {
    $source = moveGuardField('source');
    $errors = (new RepeaterFieldMoveGuard())->violations(
        [$source, moveGuardGroup(), moveGuardGroup('other')],
        [moveGuardGroup('items', [$source]), moveGuardGroup('other', [$source])],
    );
    expect($errors)->toHaveCount(2)
        ->and($errors['properties.0.repeater.fields.0']['code'])->toBe('ambiguous_destination');
});

it('refuses rebinding a moving formula to a different same-id sibling', function () {
    $source = moveGuardField('source', ['type' => 'computed', 'formula' => '{amount} * 2']);
    $amount = moveGuardField('amount', ['type' => 'number']);
    $group = moveGuardGroup('items', [$amount]);
    $errors = (new RepeaterFieldMoveGuard())->violations(
        [$source, $amount, $group],
        [$amount, moveGuardGroup('items', [$amount, $source])],
    );

    expect($errors['properties.1.repeater.fields.1']['code'])->toBe('ambiguous_reference');
});

it('checks a generator inventory for every move in an atomic update', function () {
    $first = moveGuardField('first');
    $second = moveGuardField('second');
    $inventory = (static function (): Generator {
        yield ['integration_id' => 'email', 'data' => ['field_ids' => ['first', 'second']]];
    })();
    $errors = (new RepeaterFieldMoveGuard())->violations(
        [$first, $second, moveGuardGroup()],
        [moveGuardGroup('items', [$first, $second])],
        [],
        $inventory,
    );
    expect($errors)->toHaveCount(2)
        ->and($errors['properties.0.repeater.fields.1']['code'])->toBe('integration_consumer');
});

it('names a form setting that still consumes the old scalar', function () {
    $source = moveGuardField('source');
    $errors = (new RepeaterFieldMoveGuard())->violations(
        [$source, moveGuardGroup()],
        [moveGuardGroup('items', [$source])],
        ['title' => 'Invoice', 'custom_code' => '<script>readField("source")</script>'],
    );
    expect($errors['properties.0.repeater.fields.0'])->toMatchArray([
        'code' => 'form_setting',
        'consumer' => 'Invoice',
    ]);
});
