<?php

use App\Models\Forms\Form;
use App\Rules\PropertyValidators\RepeaterPropertyValidator;
use App\Rules\RepeaterValidationRule;
use App\Service\Forms\Computed\ComputedFieldResolver;
use App\Service\Forms\RepeaterConditions;
use App\Service\Forms\RepeaterCell;
use App\Service\Forms\RepeaterDisplay;
use App\Service\Forms\RepeaterSchema;
use App\Service\Forms\RepeaterSnapshot;
use Illuminate\Support\Facades\Validator;
use Tests\TestCase;

uses(TestCase::class);

function scopedRepeaterFixture(): array
{
    return json_decode(file_get_contents(dirname(__DIR__, 5) . '/client/test/fixtures/repeater-scoped-parity.json'), true);
}

function scopedShowWhen(string $id, string $type = 'select', mixed $value = 'Equipment', string $scope = 'item'): array
{
    return ['version' => 1, 'conditions' => [
        'identifier' => $id,
        'value' => [
            'property_meta' => ['id' => $id, 'type' => $type, 'scope' => $scope, ...($scope === 'item' ? ['repeater_id' => 'lines'] : [])],
            'operator' => 'equals', 'value' => $value,
        ],
    ]];
}

beforeEach(function () {
    config(['formy.computed_fields' => true]);
});

it('normalizes phone values idempotently with client parity', function (array $case) {
    expect(\App\Service\Forms\PhoneInputValue::normalize($case['field'], $case['value']))->toBe($case['expected'])
        ->and(\App\Service\Forms\PhoneInputValue::normalize($case['field'], $case['expected']))->toBe($case['expected']);
})->with(function () {
    $cases = json_decode(file_get_contents(dirname(__DIR__, 5) . '/client/test/fixtures/phone-input-value-parity.json'), true);
    foreach ($cases as $case) {
        yield $case['name'] => [$case];
    }
});

it('uses canonical phone values on both sides of scoped item comparisons', function (string $scope, bool $reference) {
    $phone = ['id' => 'phone', 'type' => 'phone_number'];
    $condition = $reference
        ? scopedShowWhen('expected', 'text', ['field_ref' => [
            'id' => 'phone', 'type' => 'phone_number', 'scope' => $scope,
            ...($scope === 'item' ? ['repeater_id' => 'lines'] : []),
        ]], 'form')
        : scopedShowWhen('phone', 'phone_number', '+972501234567', $scope);
    $group = ['id' => 'lines', 'type' => 'repeater', 'repeater' => ['fields' => [
        ['id' => 'anchor', 'type' => 'text'],
        ...($scope === 'item' ? [$phone] : []),
        ['id' => 'detail', 'type' => 'text', 'required' => true, 'show_when' => $condition],
    ]]];
    $properties = [...($scope === 'form' ? [$phone] : []), ['id' => 'expected', 'type' => 'text'], $group];
    $entry = ['anchor' => 'present', 'detail' => 'keep', ...($scope === 'item' ? ['phone' => 'IL+972501234567'] : [])];
    $answers = ['phone' => 'IL+972501234567', 'expected' => '+972501234567', 'lines' => [$entry]];
    expect(RepeaterConditions::validateDefinition($group, $properties))->toBe([]);
    $state = app(ComputedFieldResolver::class)->resolveRepeaterEntryState($group, $entry, $properties, $answers);
    expect($state['required_ids'])->toContain('detail')
        ->and($state['values'])->toBe($entry)
        ->and($answers['phone'])->toBe('IL+972501234567');
})->with(['form', 'item'])->with([false, true]);

it('refuses generated IDs and their calculations as visibility operands without forbidding ordinary calculations', function (string $flag) {
    $generated = ['id' => 'generated', 'name' => 'Generated', 'type' => 'text', 'hidden' => true, $flag => true];
    $derived = ['id' => 'derived', 'name' => 'Derived', 'type' => 'computed', 'formula' => '{generated} + 1'];
    $group = ['id' => 'lines', 'name' => 'Items', 'type' => 'repeater', 'repeater' => ['fields' => [
        ['id' => 'name', 'name' => 'Name', 'type' => 'text'],
        ['id' => 'report', 'name' => 'Report', 'type' => 'computed', 'formula' => '{derived} * 2'],
        ['id' => 'detail', 'name' => 'Detail', 'type' => 'text', 'required' => true],
    ]]];
    foreach (['is_empty', 'is_not_empty'] as $operator) {
        $condition = scopedShowWhen('generated', 'text', null, 'form');
        $condition['conditions']['value']['operator'] = $operator;
        $group['repeater']['fields'][2]['show_when'] = $condition;
        expect(RepeaterConditions::validateDefinition($group, [$generated, $derived, $group]))
            ->toHaveKey('repeater.fields.2.show_when');
    }
    foreach (['derived' => 'form', 'report' => 'item'] as $id => $scope) {
        $group['repeater']['fields'][2]['show_when'] = scopedShowWhen($id, 'computed', 1, $scope);
        expect(RepeaterConditions::validateDefinition($group, [$generated, $derived, $group]))
            ->toHaveKey('repeater.fields.2.show_when');
    }
    $group['repeater']['fields'][2]['show_when'] = scopedShowWhen('name', 'text', [
        'field_ref' => ['id' => 'generated', 'type' => 'text', 'scope' => 'form'],
    ]);
    expect(RepeaterConditions::validateDefinition($group, [$generated, $derived, $group]))
        ->toHaveKey('repeater.fields.2.show_when');
    unset($group['repeater']['fields'][2]['show_when']);
    expect(RepeaterConditions::validateDefinition($group, [$generated, $derived, $group]))->toBe([]);
    $generated[$flag] = false;
    $group['repeater']['fields'][2]['show_when'] = scopedShowWhen('report', 'computed', 1);
    expect(RepeaterConditions::validateDefinition($group, [$generated, $derived, $group]))->toBe([]);
})->with(['generates_uuid', 'generates_auto_increment_id']);

it('preserves sibling-first visibility calculations when a sibling shadows a generated root', function () {
    $group = ['id' => 'lines', 'type' => 'repeater', 'repeater' => ['fields' => [
        ['id' => 'generated', 'type' => 'number'],
        ['id' => 'report', 'type' => 'computed', 'formula' => '{generated} + 1'],
        ['id' => 'detail', 'type' => 'text', 'show_when' => scopedShowWhen('report', 'computed', 2)],
    ]]];
    expect(RepeaterConditions::validateDefinition($group, [
        ['id' => 'generated', 'type' => 'text', 'generates_uuid' => true], $group,
    ]))->toBe([]);
});

it('shares the client scalar contract for dependency inputs', function (array $case) {
    expect(RepeaterCell::isUsable($case['field'], $case['value']))->toBe($case['usable']);
})->with(function () {
    $cases = json_decode(file_get_contents(dirname(__DIR__, 5) . '/client/test/fixtures/repeater-scalar-parity.json'), true);
    foreach ($cases as $case) {
        yield $case['name'] => [$case];
    }
});

it('matches the client fixture including inactive inputs, exact amounts, collisions and calendar month', function () {
    $fixture = scopedRepeaterFixture();
    $form = new Form(['properties' => $fixture['properties']]);
    $group = $fixture['properties'][4];
    $resolver = app(ComputedFieldResolver::class);

    expect(RepeaterConditions::validateDefinition($group, $fixture['properties']))->toBe([]);
    $resolved = $resolver->resolveRepeaterValuesForForm($form, $fixture['answers']);
    expect($resolved['lines'])->toEqual(array_column($fixture['states'], 'values'));
    foreach ($fixture['answers']['lines'] as $index => $entry) {
        $state = $resolver->resolveRepeaterEntryState($group, $entry, $fixture['properties'], $fixture['answers']);
        expect($state['values'])->toEqual($fixture['states'][$index]['values'])
            ->and($state['active_ids'])->toBe($fixture['states'][$index]['activeIds'])
            ->and($state['visible_ids'])->toBe($fixture['states'][$index]['visibleIds'])
            ->and($state['required_ids'])->toBe($fixture['states'][$index]['requiredIds']);
    }
    expect($fixture['answers']['lines'][1]['subcategory'])->toBe('Laptops');
});

it('resolves field-reference comparisons in explicit scopes and retains sibling-first formulas', function () {
    $group = ['id' => 'lines', 'name' => 'Lines', 'type' => 'repeater', 'repeater' => ['fields' => [
        ['id' => 'match', 'name' => 'Match', 'type' => 'text', 'show_when' => scopedShowWhen('amount', 'number', ['field_ref' => ['id' => 'amount', 'type' => 'number', 'scope' => 'form']])],
        ['id' => 'amount', 'name' => 'Amount', 'type' => 'number'],
        ['id' => 'report', 'name' => 'Report', 'type' => 'computed', 'formula' => '-{amount}'],
    ]]];
    $properties = [['id' => 'amount', 'type' => 'number'], $group];
    $resolver = app(ComputedFieldResolver::class);
    expect(RepeaterConditions::validateDefinition($group, $properties))->toBe([]);
    expect($resolver->resolveRepeaterEntryState($group, ['amount' => 10, 'match' => 'yes'], $properties, ['amount' => 10])['values'])
        ->toEqual(['amount' => 10, 'match' => 'yes', 'report' => -10]);
    expect($resolver->resolveRepeaterEntryState($group, ['amount' => 10, 'match' => 'stale'], $properties, ['amount' => 20])['values'])
        ->toEqual(['amount' => 10, 'report' => -10]);
});

it('refuses missing, cross-group, ambiguous and incompatible condition references', function (Closure $change) {
    $fixture = scopedRepeaterFixture();
    $group = $fixture['properties'][4];
    $change($group['repeater']['fields'][0]);
    $errors = RepeaterConditions::validateDefinition($group, [...array_slice($fixture['properties'], 0, 4), $group]);
    expect($errors)->toHaveKey('repeater.fields.0.show_when')
        ->and($errors['repeater.fields.0.show_when'])->toContain('בשדה "Subcategory":')
        ->toMatch('/בחרו|הזינו|הסירו|בטלו|טענו|צמצמו|בדקו|הוסיפו/u');
})->with([
    'missing source' => [function (&$field) {
        $field['show_when']['conditions']['value']['property_meta']['id'] = 'deleted';
    }],
    'cross-group source' => [function (&$field) {
        $field['show_when']['conditions']['value']['property_meta']['repeater_id'] = 'other';
    }],
    'unscoped source' => [function (&$field) {
        unset($field['show_when']['conditions']['value']['property_meta']['scope']);
    }],
    'wrong source type' => [function (&$field) {
        $field['show_when']['conditions']['value']['property_meta']['type'] = 'number';
    }],
    'whole list' => [function (&$field) {
        $field['show_when'] = scopedShowWhen('lines', 'repeater', 'x', 'form');
    }],
    'self reference' => [function (&$field) {
        $field['show_when'] = scopedShowWhen('subcategory', 'text', 'x');
    }],
    'wrong comparison type' => [function (&$field) {
        $field['show_when']['conditions']['value']['value'] = ['field_ref' => ['id' => 'amount', 'type' => 'number', 'scope' => 'item', 'repeater_id' => 'lines']];
    }],
    'ambiguous comparison mention' => [function (&$field) {
        $field['show_when']['conditions']['value']['value'] = '<span mention="true" mention-field-id="category">Category</span>';
    }],
    'unknown version' => [function (&$field) {
        $field['show_when']['version'] = 2;
    }],
    'hidden conflict' => [function (&$field) {
        $field['hidden'] = true;
    }],
    'unsupported operator' => [function (&$field) {
        $field['show_when']['conditions']['value']['operator'] = 'invented';
    }],
    'non-scalar literal' => [function (&$field) {
        $field['show_when']['conditions']['value']['value'] = ['Equipment'];
    }],
    'empty comparison id' => [function (&$field) {
        $field['show_when']['conditions']['value']['value'] = ['field_ref' => ['id' => '', 'type' => 'select', 'scope' => 'form']];
    }],
    'malformed show-when' => [function (&$field) {
        $field['show_when'] = false;
    }],
    'unsupported tree action' => [function (&$field) {
        $field['show_when']['conditions']['actions'] = ['hide-block'];
    }],
    'wrong result metadata' => [function (&$field) {
        $field['show_when']['conditions']['value']['property_meta']['result_type'] = [];
    }],
]);

it('rejects condition/calculation cycles and cannot trust forged cyclic answers', function () {
    $fixture = scopedRepeaterFixture();
    $group = $fixture['properties'][4];
    $group['repeater']['fields'][0]['show_when'] = scopedShowWhen('report', 'computed', -100);
    $group['repeater']['fields'][5]['formula'] = '{subcategory}';
    $properties = [...array_slice($fixture['properties'], 0, 4), $group];
    expect(RepeaterConditions::validateDefinition($group, $properties))->toHaveKeys(['repeater.fields.0.show_when', 'repeater.fields.5.formula']);
    $state = app(ComputedFieldResolver::class)->resolveRepeaterEntryState($group, $fixture['answers']['lines'][0], $properties, $fixture['answers']);
    expect($state['values'])->not->toHaveKey('subcategory')
        ->and($state['values']['report'])->toBeNull()
        ->and($state['values']['row_month'])->toBe(12.0);
});

it('clears invalid-source dependents without hiding the active validation error', function () {
    $fixture = scopedRepeaterFixture();
    $group = $fixture['properties'][4];
    $group['repeater']['fields'][0] = ['id' => 'subcategory', 'name' => 'Subcategory', 'type' => 'select', 'select' => ['options' => [['id' => 'ok', 'name' => 'Current']]]];
    $group['repeater']['fields'][1]['show_when'] = scopedShowWhen('subcategory', 'select', 'Removed');
    $entry = ['category' => 'Equipment', 'amount' => 1, 'subcategory' => 'Removed', 'detail' => 'stale'];
    $state = app(ComputedFieldResolver::class)->resolveRepeaterEntryState($group, $entry, $fixture['properties']);
    expect($state['values']['subcategory'])->toBe('Removed')
        ->and($state['values'])->not->toHaveKey('detail');
    $validator = Validator::make(['lines' => [$entry]], ['lines' => [new RepeaterValidationRule($group, false, [], false, $fixture['properties'])]]);
    expect($validator->fails())->toBeTrue()
        ->and($validator->errors()->keys())->toContain('lines.0.subcategory');
});

it('does not create phantom answered items from inactive raw values or hidden constants', function () {
    $fixture = scopedRepeaterFixture();
    $group = $fixture['properties'][4];
    $group['repeater']['fields'][] = ['id' => 'constant', 'name' => 'Constant', 'type' => 'computed', 'formula' => '42', 'hidden' => true];
    $state = app(ComputedFieldResolver::class)->resolveRepeaterEntryState($group, ['subcategory' => 'stale', 'detail' => 'stale', 'report' => 999], $fixture['properties'], $fixture['answers']);
    expect($state['values']['constant'])->toBeNull()
        ->and(RepeaterSchema::entryIsEmpty($state['values'], $group))->toBeTrue();
});

it('explains conditional-only list requirements without bypassing the minimum or blocking valid definitions', function () {
    $group = ['id' => 'lines', 'name' => 'פריטים', 'type' => 'repeater', 'required' => true, 'min_entries' => 2, 'repeater' => ['fields' => [
        ['id' => 'detail', 'name' => 'פירוט', 'type' => 'text', 'show_when' => scopedShowWhen('category', 'select', 'Root A', 'form')],
        ['id' => 'report', 'name' => 'דוח', 'type' => 'computed', 'hidden' => true, 'formula' => '1'],
    ]]];
    $properties = [scopedRepeaterFixture()['properties'][0], $group];
    $availability = RepeaterSchema::definitionAvailability($group);
    expect($availability)->toMatchArray(['requires_input' => true, 'has_input' => true, 'has_unconditional_input' => false])
        ->and($availability['warning'])->toContain('ודאו שיש שאלה זמינה', 'חובת המילוי')
        ->and((new RepeaterPropertyValidator())->validate($group, 1, ['properties' => $properties]))->toBe([]);
    $validator = Validator::make(['lines' => []], ['lines' => [
        new RepeaterValidationRule($group, true, ['category' => 'Root B'], false, $properties),
    ]]);
    expect($validator->fails())->toBeTrue()
        ->and($validator->errors()->first('lines'))->toContain('2 פריטים', 'כרגע אין בה שאלות', 'שנו תשובה', 'פנו לבעל הטופס');
    $missing = Validator::make([], ['lines' => [
        new RepeaterValidationRule($group, true, ['category' => 'Root B'], false, $properties),
    ]]);
    expect($missing->fails())->toBeTrue()
        ->and($missing->errors()->first('lines'))->toContain('כרגע אין בה שאלות');
    $partial = Validator::make(['lines' => []], ['lines' => [
        new RepeaterValidationRule($group, true, ['category' => 'Root B'], true, $properties),
    ]]);
    expect($partial->passes())->toBeTrue()
        ->and($group['required'])->toBeTrue()
        ->and($group['min_entries'])->toBe(2);
});

it('treats false and zero custom choices as nonempty scoped answers', function ($value) {
    $showWhen = scopedShowWhen('choice', 'select', null);
    $showWhen['conditions']['value']['operator'] = 'is_not_empty';
    $group = ['id' => 'lines', 'type' => 'repeater', 'repeater' => ['fields' => [
        ['id' => 'choice', 'type' => 'select', 'allow_creation' => true, 'select' => ['options' => []]],
        ['id' => 'detail', 'type' => 'text', 'show_when' => $showWhen],
    ]]];
    $resolver = app(ComputedFieldResolver::class);
    expect($resolver->resolveRepeaterEntryState($group, ['choice' => $value, 'detail' => 'Kept'])['values'])->toBe(['choice' => $value, 'detail' => 'Kept'])
        ->and($resolver->resolveRepeaterEntryState($group, ['choice' => null, 'detail' => 'Removed'])['values'])->toBe(['choice' => null]);
})->with([false, 0, '0']);

it('budgets effective rows without letting inactive input disable unrelated calculations', function () {
    $fixture = scopedRepeaterFixture();
    $other = ['id' => 'other', 'type' => 'repeater', 'repeater' => ['fields' => array_map(fn ($i) => [
        'id' => 'f' . $i, 'type' => 'text', 'show_when' => scopedShowWhen('category', 'select', 'Root A', 'form'),
    ], range(0, 9))]];
    $form = new Form(['properties' => [...$fixture['properties'], $other]]);
    $answers = [...$fixture['answers'], 'category' => 'Root B', 'other' => array_fill(0, 100, ['f0' => 'inactive'])];
    $values = app(ComputedFieldResolver::class)->resolveRepeaterValuesForForm($form, $answers);
    expect(array_column($values['lines'], 'report'))->toEqual([-100, -100, -100])
        ->and(array_filter($values['other'], fn ($entry) => !RepeaterSchema::entryIsEmpty($entry, $other)))->toBe([])
        ->and($answers['other'][0]['f0'])->toBe('inactive');
});

it('does not read a withheld root option id or hidden root answer as an active dependency', function () {
    $group = ['id' => 'lines', 'type' => 'repeater', 'repeater' => ['fields' => [
        ['id' => 'detail', 'type' => 'text', 'show_when' => scopedShowWhen('choice', 'select', 'Allowed', 'form')],
        ['id' => 'value', 'type' => 'number'],
    ]]];
    $condition = scopedShowWhen('enabled', 'checkbox', null, 'form')['conditions'];
    $condition['value']['operator'] = 'is_checked';
    $choice = ['id' => 'choice', 'type' => 'select', 'select' => ['options' => [['id' => 'allowed-id', 'name' => 'Allowed', 'conditions' => $condition]]]];
    $properties = [['id' => 'enabled', 'type' => 'checkbox'], $choice, $group];
    $entry = ['detail' => 'stale', 'value' => 1];
    $resolver = app(ComputedFieldResolver::class);
    expect($resolver->resolveRepeaterEntryState($group, $entry, $properties, ['enabled' => true, 'choice' => 'allowed-id'])['values'])->toHaveKey('detail')
        ->and($resolver->resolveRepeaterEntryState($group, $entry, $properties, ['enabled' => false, 'choice' => 'allowed-id'])['values'])->not->toHaveKey('detail');
    $properties[1]['select']['options'][0]['conditions'] = null;
    $properties[1]['hidden'] = true;
    $properties[1]['logic'] = ['conditions' => $condition, 'actions' => ['show-block']];
    expect($resolver->resolveRepeaterEntryState($group, $entry, $properties, ['enabled' => false, 'choice' => 'allowed-id'])['values'])->not->toHaveKey('detail');
});

it('validates both operands time scales and bounds new trees', function () {
    $fixture = scopedRepeaterFixture();
    $group = $fixture['properties'][4];
    $group['repeater']['fields'][0]['show_when'] = scopedShowWhen('invoice_date', 'date', [
        'field_ref' => ['id' => 'clock', 'type' => 'date', 'scope' => 'form'],
    ], 'form');
    $properties = [...$fixture['properties'], ['id' => 'clock', 'type' => 'date', 'time_only' => true]];
    expect(RepeaterConditions::validateDefinition($group, $properties))->toHaveKey('repeater.fields.0.show_when');
    $leaf = scopedShowWhen('category')['conditions'];
    foreach (['count', 'depth', 'size'] as $limit) {
        $conditions = $leaf;
        if ($limit === 'count') {
            $conditions = ['operatorIdentifier' => 'and', 'children' => array_fill(0, 101, $leaf)];
        } elseif ($limit === 'depth') {
            for ($i = 0; $i < 11; $i++) {
                $conditions = ['operatorIdentifier' => 'and', 'children' => [$conditions]];
            }
        } else {
            $conditions['value']['value'] = str_repeat('א', 40000);
        }
        $group['repeater']['fields'][0]['show_when'] = ['version' => 1, 'conditions' => $conditions];
        expect(RepeaterConditions::validateDefinition($group, $properties))->toHaveKey('repeater.fields.0.show_when');
    }
});

it('preserves historical cells without applying a newer condition and updates the calculation hash', function () {
    $fixture = scopedRepeaterFixture();
    $group = $fixture['properties'][4];
    $snapshot = RepeaterSnapshot::capture([$group]);
    $form = new Form(['properties' => $fixture['properties']]);
    $hash = ComputedFieldResolver::formulaHash($form);
    $group['repeater']['fields'][0]['show_when'] = scopedShowWhen('category', 'select', 'Never matches');
    $group['repeater']['fields'][0]['name'] = 'Renamed later';
    $form->properties = [...array_slice($fixture['properties'], 0, 4), $group];
    $fields = RepeaterSnapshot::fieldsFor(['repeaters' => $snapshot], 'lines', $group);
    expect(RepeaterDisplay::line([['category' => 'Travel', 'subcategory' => 'Historical value']], $fields))
        ->toContain('Subcategory: Historical value')->not->toContain('Renamed later')
        ->and(ComputedFieldResolver::formulaHash($form))->not->toBe($hash);
});

it('allows bounded response-local scalar choices without mutating the catalog', function (mixed $value) {
    $group = ['id' => 'lines', 'type' => 'repeater', 'name' => 'Lines', 'repeater' => ['fields' => [
        ['id' => 'choice', 'name' => 'Choice', 'type' => 'select', 'allow_creation' => true, 'select' => ['options' => [['id' => 'a', 'name' => 'Existing']]]],
    ]]];
    $validator = Validator::make(['lines' => [['choice' => $value]]], ['lines' => [new RepeaterValidationRule($group, true)]]);
    expect($validator->passes())->toBeTrue()
        ->and(RepeaterSchema::entryIsEmpty(['choice' => $value], $group))->toBeFalse()
        ->and($group['repeater']['fields'][0]['select']['options'])->toBe([['id' => 'a', 'name' => 'Existing']]);
})->with(['Unicode' => ['תשובה חדשה'], 'zero' => [0], 'false' => [false], 'maximum' => [str_repeat('א', 1000)]]);

it('refuses oversized, malformed and payment-card custom choices on full and partial paths', function (mixed $value, bool $partial) {
    $group = ['id' => 'lines', 'type' => 'repeater', 'name' => 'Lines', 'repeater' => ['fields' => [
        ['id' => 'choice', 'name' => 'Choice', 'type' => 'select', 'allow_creation' => true, 'select' => ['options' => [['id' => 'a', 'name' => 'Existing']]]],
    ]]];
    $validator = Validator::make(['lines' => [['choice' => $value]]], ['lines' => [new RepeaterValidationRule($group, false, [], $partial)]]);
    expect($validator->fails())->toBeTrue()->and($validator->errors()->keys())->toContain('lines.0.choice');
})->with([
    'too long' => [str_repeat('א', 1001)],
    'array' => [['new']],
    'empty array' => [[]],
    'object' => [['value' => 'new']],
    'payment card' => ['4242 4242 4242 4242'],
])->with([false, true]);

it('rejects unsupported new child and option capabilities rather than storing ignored input', function () {
    $fixture = scopedRepeaterFixture();
    $group = $fixture['properties'][4];
    $group['repeater']['fields'][3]['allow_other'] = true;
    $group['repeater']['fields'][3]['unsupported_setting'] = true;
    $group['repeater']['fields'][3]['select']['options'][0]['conditions'] = scopedShowWhen('category')['conditions'];
    $errors = (new RepeaterPropertyValidator())->validate($group, 0, ['properties' => $fixture['properties']]);
    expect($errors)->toHaveKeys(['repeater.fields.3.allow_other', 'repeater.fields.3.unsupported_setting', 'repeater.fields.3.select.options.0.conditions']);
});
