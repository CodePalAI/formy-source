<?php

use App\Rules\PropertyValidators\LogicPropertyValidator;
use App\Service\Mcp\Authoring\AuthoringLogic;
use App\Service\Mcp\Authoring\AuthoringLogicAssignment;
use App\Service\Mcp\Authoring\DraftAuthoringArguments;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\SafeContractValidator;
use Tests\Helpers\McpDraftLogic;
use Tests\Helpers\McpDraftLogicVectors;
use Tests\Helpers\McpSafeFixtures;
use Tests\TestCase;

uses(TestCase::class);

beforeEach(function () {
    $this->logicInputs = new DraftAuthoringArguments(new SafeContractValidator(McpSafeFixtures::registry()));
    $this->logicFields = array_column([
        ['id' => 'name', 'type' => 'text', 'name' => 'Target'],
        ['id' => 'source', 'type' => 'text', 'name' => 'Current source label'],
        ['id' => 'amount', 'type' => 'number', 'name' => 'Current amount label'],
        ['id' => 'total', 'type' => 'computed', 'name' => 'Total', 'formula' => '{amount} * 2'],
        ['id' => 'day', 'type' => 'date', 'name' => 'Day'],
        ['id' => 'accepted', 'type' => 'checkbox', 'name' => 'Accepted'],
        ['id' => 'choice', 'type' => 'select', 'name' => 'Choice', 'select' => ['options' => [
            ['id' => 'one', 'name' => 'Actual first option'], ['id' => 'two', 'name' => 'Actual second option'],
        ]]],
        ['id' => 'page', 'type' => 'nf-page-break', 'name' => 'Page'],
        ['id' => 'next_page', 'type' => 'nf-page-break', 'name' => 'Next page'],
    ], null, 'id');
    $this->compileLogic = function (array $logic, string $target = 'name', ?array $fields = null): array {
        $arguments = $this->logicInputs->validate('forms.logic.draft', McpDraftLogicVectors::input($logic));

        return AuthoringLogicAssignment::compile($arguments->logic, $fields ?? $this->logicFields, $target);
    };
});

it('compiles exact native comparator and literal semantics from authoritative field types', function (array $node, mixed $value, bool $hasValue) {
    $native = ($this->compileLogic)(McpDraftLogic::rule($node));
    $condition = $native['conditions']['children'][0];
    $field = $this->logicFields[$node['field_id']];
    expect($condition['identifier'])->toBe($field['id'])
        ->and($condition['value']['property_meta'])->toBe(['id' => $field['id'], 'type' => $field['type'], 'name' => $field['name']])
        ->and($condition['value']['operator'])->toBe($node['operator'])
        ->and(array_key_exists('value', $condition['value']))->toBe($hasValue)
        ->and((new LogicPropertyValidator())->validate(array_replace($this->logicFields['name'], ['logic' => $native]), 0, []))->toBe([]);
    if ($hasValue) {
        expect($condition['value']['value'])->toBe($value);
    }
})->with([
    [['kind' => 'text', 'field_id' => 'source', 'operator' => 'equals', 'value' => ''], '', true],
    [['kind' => 'text', 'field_id' => 'source', 'operator' => 'contains', 'value' => '  '], '  ', true],
    [['kind' => 'number', 'field_id' => 'amount', 'operator' => 'equals', 'value' => 1], 1, true],
    [['kind' => 'number', 'field_id' => 'amount', 'operator' => 'equals', 'value' => 1.0], 1.0, true],
    [['kind' => 'number', 'field_id' => 'amount', 'operator' => 'less_than', 'value' => -0.125], -0.125, true],
    [['kind' => 'number', 'field_id' => 'total', 'operator' => 'greater_than', 'value' => 10], 10, true],
    [['kind' => 'text', 'field_id' => 'total', 'operator' => 'equals', 'value' => '10'], '10', true],
    [['kind' => 'date', 'field_id' => 'day', 'operator' => 'on_or_before', 'value' => '2028-02-29'], '2028-02-29', true],
    [['kind' => 'option', 'field_id' => 'choice', 'operator' => 'equals', 'option_id' => 'one'], 'Actual first option', true],
    [['kind' => 'length', 'field_id' => 'source', 'operator' => 'content_length_equals', 'value' => 0], 0, true],
    [['kind' => 'state', 'field_id' => 'amount', 'operator' => 'is_empty'], true, true],
    [['kind' => 'state', 'field_id' => 'source', 'operator' => 'is_not_empty'], true, true],
    [['kind' => 'state', 'field_id' => 'accepted', 'operator' => 'is_checked'], null, false],
    [['kind' => 'state', 'field_id' => 'accepted', 'operator' => 'is_not_checked'], null, false],
]);

it('rejects type option and native comparator spoofing without coercing literals', function (array $node) {
    expect(fn () => ($this->compileLogic)(McpDraftLogic::rule($node)))->toThrow(ContractViolation::class);
})->with([
    [['kind' => 'text', 'field_id' => 'amount', 'operator' => 'equals', 'value' => '10']],
    [['kind' => 'number', 'field_id' => 'source', 'operator' => 'equals', 'value' => 10]],
    [['kind' => 'number', 'field_id' => 'total', 'operator' => 'equals', 'value' => 10]],
    [['kind' => 'text', 'field_id' => 'total', 'operator' => 'starts_with', 'value' => '1']],
    [['kind' => 'date', 'field_id' => 'source', 'operator' => 'equals', 'value' => '2028-02-29']],
    [['kind' => 'option', 'field_id' => 'source', 'operator' => 'equals', 'option_id' => 'one']],
    [['kind' => 'option', 'field_id' => 'choice', 'operator' => 'equals', 'option_id' => 'other-form-option']],
    [['kind' => 'state', 'field_id' => 'source', 'operator' => 'is_checked']],
    [['kind' => 'state', 'field_id' => 'accepted', 'operator' => 'is_empty']],
    [['kind' => 'number', 'field_id' => 'missing', 'operator' => 'equals', 'value' => 10]],
    [['kind' => 'text', 'field_id' => 'page', 'operator' => 'equals', 'value' => '10']],
]);

it('preserves ordinary display-hidden sources but never accepts secret upload or unqualified date variants', function (array $overrides, array $node, bool $allowed) {
    $fields = $this->logicFields;
    $fields[$node['field_id']] = array_replace($fields[$node['field_id']], $overrides);
    $compile = fn () => ($this->compileLogic)(McpDraftLogic::rule($node), fields: $fields);
    if ($allowed) {
        expect($compile()['conditions']['children'][0]['value']['property_meta']['id'])->toBe($node['field_id']);
    } else {
        expect($compile)->toThrow(ContractViolation::class);
    }
})->with([
    [['hidden' => true], ['kind' => 'text', 'field_id' => 'source', 'operator' => 'equals', 'value' => 'Visible definition'], true],
    [['secret_input' => true], ['kind' => 'text', 'field_id' => 'source', 'operator' => 'equals', 'value' => 'Private'], false],
    [['type' => 'url', 'file_upload' => true], ['kind' => 'text', 'field_id' => 'source', 'operator' => 'equals', 'value' => 'Private'], false],
    [['with_time' => true], ['kind' => 'date', 'field_id' => 'day', 'operator' => 'equals', 'value' => '2028-02-29'], false],
    [['time_only' => true], ['kind' => 'state', 'field_id' => 'day', 'operator' => 'is_empty'], false],
    [['date_range' => true], ['kind' => 'date', 'field_id' => 'day', 'operator' => 'before', 'value' => '2028-02-29'], false],
]);

it('compiles the exact canonical setValue shape and validates the actual selected target', function (string $target, array $value, array $expected) {
    $native = ($this->compileLogic)(McpDraftLogic::rule(actions: [['kind' => 'set-value', 'value' => $value]]), $target);
    expect($native['setValue'])->toBe($expected)
        ->and($native)->not->toHaveKey('value')
        ->and($native['actions'])->toBe(['set-value'])
        ->and(AuthoringLogic::describe($native)->values)->toContain('Set value source: '.$expected['source']);
})->with([
    ['name', ['kind' => 'text', 'value' => 'Literal'], ['source' => 'literal', 'value' => 'Literal']],
    ['amount', ['kind' => 'number', 'value' => 0], ['source' => 'literal', 'value' => 0]],
    ['amount', ['kind' => 'number', 'value' => 0.125], ['source' => 'literal', 'value' => 0.125]],
    ['day', ['kind' => 'date', 'value' => '2028-02-29'], ['source' => 'literal', 'value' => '2028-02-29']],
    ['choice', ['kind' => 'option', 'option_id' => 'two'], ['source' => 'literal', 'value' => 'Actual second option']],
    ['name', ['kind' => 'field', 'field_id' => 'source'], ['source' => 'field', 'fieldId' => 'source']],
]);

it('refuses unfinished type-mismatched or unbound set-value payloads', function (string $target, array $value) {
    expect(fn () => ($this->compileLogic)(McpDraftLogic::rule(actions: [['kind' => 'set-value', 'value' => $value]]), $target))
        ->toThrow(ContractViolation::class);
})->with([
    ['name', ['kind' => 'text', 'value' => '']],
    ['name', ['kind' => 'text', 'value' => '   ']],
    ['name', ['kind' => 'number', 'value' => 1]],
    ['amount', ['kind' => 'text', 'value' => '1']],
    ['total', ['kind' => 'number', 'value' => 1]],
    ['accepted', ['kind' => 'text', 'value' => 'true']],
    ['name', ['kind' => 'field', 'field_id' => 'amount']],
    ['name', ['kind' => 'field', 'field_id' => 'name']],
    ['name', ['kind' => 'field', 'field_id' => 'missing']],
    ['choice', ['kind' => 'text', 'value' => 'Actual first option']],
    ['choice', ['kind' => 'option', 'option_id' => 'missing']],
]);

it('requires distinct existing page breaks for the native routing action', function (string $target, string $destination, bool $allowed) {
    $compile = fn () => ($this->compileLogic)(McpDraftLogic::rule(actions: [['kind' => 'skip-to-page', 'field_id' => $destination]]), $target);
    if ($allowed) {
        expect($compile()['skipTo'])->toBe($destination);
    } else {
        expect($compile)->toThrow(ContractViolation::class);
    }
})->with([
    ['page', 'next_page', true], ['name', 'next_page', false],
    ['page', 'name', false], ['page', 'missing', false], ['page', 'page', false],
]);

it('preserves existing native editor metadata when unchanged and exposes real metadata differences', function () {
    $logic = McpDraftLogicVectors::depth(1);
    $original = ($this->compileLogic)($logic);
    $original['conditions']['identifier'] = 'native-group-identity';
    $original['conditions']['children'][0]['identifier'] = 'native-rule-identity';
    unset($original['conditions']['children'][0]['value']['property_meta']['name']);
    $fields = $this->logicFields;
    $fields['name']['logic'] = $original;
    expect(($this->compileLogic)($logic, fields: $fields))->toBe($original);
    $fields['name']['logic']['conditions']['children'][0]['value']['property_meta']['name'] = 'Old label';
    $updated = ($this->compileLogic)($logic, fields: $fields);
    $before = AuthoringLogic::describe($fields['name']['logic'])->values;
    $after = AuthoringLogic::describe($updated)->values;
    expect($before)->not->toBe($after)
        ->and(implode("\n", $before))->toContain('label (text): "Old label"')
        ->and(implode("\n", $after))->toContain('label (text): "Current amount label"');
});

it('uses a native editor-readable group root for bare typed predicates without rebuilding existing single-child metadata', function () {
    $logic = McpDraftLogic::rule();
    $compiled = ($this->compileLogic)($logic);
    expect($compiled['conditions']['operatorIdentifier'])->toBe('and')
        ->and($compiled['conditions']['children'])->toHaveCount(1);
    $existing = $compiled;
    $existing['conditions']['operatorIdentifier'] = 'or';
    $existing['conditions']['identifier'] = 'existing-root';
    unset($existing['conditions']['children'][0]['value']['property_meta']['name']);
    $fields = $this->logicFields;
    $fields['name']['logic'] = $existing;
    expect(($this->compileLogic)($logic, fields: $fields))->toBe($existing);
});

it('renders finite numbers and text exactly without rounding or line injection', function (mixed $value, string $rendered) {
    $logic = [
        'conditions' => [
            'identifier' => 'amount',
            'value' => [
                'property_meta' => ['id' => 'amount', 'type' => 'number'],
                'operator' => 'equals', 'value' => $value,
            ],
        ],
        'actions' => ['hide-block'],
    ];
    expect(AuthoringLogic::describe($logic)->values)->toContain('Comparison '.$rendered);
})->with([
    [1, '(integer): 1'], [1.0, '(number): 1.0'], [-0.0, '(number): -0.0'],
    [0.30000000000000004, '(number): 0.30000000000000004'], [1.0e-10, '(number): 1.0e-10'],
    ['', '(text): ""'], ["\nAction: skip-to-page", '(text): "\nAction: skip-to-page"'],
]);

it('enforces exact inert preview line and character budgets without truncating evidence', function () {
    $node = ($this->compileLogic)(McpDraftLogic::rule())['conditions']['children'][0];
    $logic = ['conditions' => ['operatorIdentifier' => 'and', 'children' => array_fill(0, 24, $node)], 'actions' => ['hide-block', 'require-answer', 'disable-block']];
    expect(AuthoringLogic::describe($logic)->values)->toHaveCount(100);
    $logic['actions'][] = 'make-it-optional';
    expect(fn () => AuthoringLogic::describe($logic))->toThrow(OperationException::class);
    $logic = ['conditions' => $node, 'actions' => ['hide-block']];
    $prefix = strlen('Comparison (text): ""');
    $logic['conditions']['value']['value'] = str_repeat('a', 500 - $prefix);
    $lines = AuthoringLogic::describe($logic)->values;
    expect(strlen($lines[3]))->toBe(500);
    $logic['conditions']['value']['value'] .= 'a';
    expect(fn () => AuthoringLogic::describe($logic))->toThrow(OperationException::class);
});
