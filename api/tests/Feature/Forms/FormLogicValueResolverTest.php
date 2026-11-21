<?php

use App\Models\Forms\Form;
use App\Service\Forms\FormLogicValueResolver;

/**
 * What the browser writes into a field is a claim; this is what gets stored.
 * The two must agree exactly, so these cases mirror
 * `client/test/unit/a-rule-that-fills-in-a-value.spec.ts` one for one.
 */
function valueCondition(string $fieldId, string $value): array
{
    return [
        'operatorIdentifier' => 'and',
        'children' => [
            [
                'identifier' => $fieldId,
                'value' => [
                    'operator' => 'equals',
                    'property_meta' => ['id' => $fieldId, 'type' => 'select'],
                    'value' => $value,
                ],
            ],
        ],
    ];
}

function valueField(string $id, array $overrides = []): array
{
    return array_merge(['id' => $id, 'name' => $id, 'type' => 'text'], $overrides);
}

function withSetValue(string $id, ?array $conditions, array $setValue, array $overrides = []): array
{
    return valueField($id, array_merge($overrides, [
        'logic' => [
            'conditions' => $conditions,
            'actions' => ['set-value'],
            'setValue' => $setValue,
        ],
    ]));
}

function valueForm(array ...$properties): Form
{
    $form = new Form();
    $form->properties = $properties;

    return $form;
}

it('writes nothing when the form has no rules', function () {
    expect(FormLogicValueResolver::resolve(valueForm(valueField('a')), ['a' => 'x']))->toBe([]);
});

it('writes a fixed value while the condition holds', function () {
    $form = valueForm(
        valueField('source', ['type' => 'select']),
        withSetValue('tag', valueCondition('source', 'hospital'), ['source' => 'literal', 'value' => 'medical']),
    );

    expect(FormLogicValueResolver::resolve($form, ['source' => 'hospital']))->toBe(['tag' => 'medical']);
});

it('leaves the answer alone once the condition stops holding', function () {
    $form = valueForm(
        valueField('source', ['type' => 'select']),
        withSetValue('tag', valueCondition('source', 'hospital'), ['source' => 'literal', 'value' => 'medical']),
    );

    expect(FormLogicValueResolver::resolve($form, ['source' => 'clinic']))->toBe([]);
});

it('overwrites a value the payload claimed for itself', function () {
    $form = valueForm(
        valueField('source', ['type' => 'select']),
        withSetValue('tag', valueCondition('source', 'hospital'), ['source' => 'literal', 'value' => 'medical']),
    );

    // The whole point of running this again on the server.
    expect(FormLogicValueResolver::resolve($form, ['source' => 'hospital', 'tag' => 'vip']))
        ->toBe(['tag' => 'medical']);
});

it('copies another answer', function () {
    $form = valueForm(
        valueField('billing'),
        withSetValue('shipping', valueCondition('same', 'yes'), ['source' => 'field', 'fieldId' => 'billing']),
    );

    expect(FormLogicValueResolver::resolve($form, ['same' => 'yes', 'billing' => 'רחוב הרצל 5']))
        ->toBe(['shipping' => 'רחוב הרצל 5']);
});

it('copies an unanswered field as empty rather than skipping the rule', function () {
    $form = valueForm(
        withSetValue('copy', valueCondition('same', 'yes'), ['source' => 'field', 'fieldId' => 'missing']),
    );

    $resolved = FormLogicValueResolver::resolve($form, ['same' => 'yes']);

    expect($resolved)->toHaveKey('copy')
        ->and($resolved['copy'])->toBeNull();
});

it('never fires a rule with nothing to write', function () {
    $form = valueForm(
        withSetValue('tag', valueCondition('source', 'hospital'), ['source' => 'literal', 'value' => '   ']),
    );

    expect(FormLogicValueResolver::resolve($form, ['source' => 'hospital']))->toBe([]);
});

it('never fires a rule that has not chosen a source field yet', function () {
    $form = valueForm(
        withSetValue('tag', valueCondition('source', 'hospital'), ['source' => 'field', 'fieldId' => null]),
    );

    expect(FormLogicValueResolver::resolve($form, ['source' => 'hospital']))->toBe([]);
});

it('never fires when the action was not chosen', function () {
    $form = valueForm(
        valueField('tag', [
            'logic' => [
                'conditions' => valueCondition('source', 'hospital'),
                'actions' => ['hide-block'],
                'setValue' => ['source' => 'literal', 'value' => 'medical'],
            ],
        ]),
    );

    expect(FormLogicValueResolver::resolve($form, ['source' => 'hospital']))->toBe([]);
});

it('never treats a rule without conditions as applying to everyone', function () {
    $form = valueForm(
        withSetValue('tag', null, ['source' => 'literal', 'value' => 'medical']),
    );

    expect(FormLogicValueResolver::resolve($form, ['source' => 'hospital']))->toBe([]);
});

it('lets one rule read what another wrote, whatever order they are stored in', function () {
    $form = valueForm(
        withSetValue('second', valueCondition('first', 'medical'), ['source' => 'literal', 'value' => 'urgent']),
        withSetValue('first', valueCondition('source', 'hospital'), ['source' => 'literal', 'value' => 'medical']),
    );

    expect(FormLogicValueResolver::resolve($form, ['source' => 'hospital']))
        ->toBe(['second' => 'urgent', 'first' => 'medical']);
});

it('settles instead of looping when two rules feed each other', function () {
    $form = valueForm(
        withSetValue('a', valueCondition('b', 'yes'), ['source' => 'literal', 'value' => 'no']),
        withSetValue('b', valueCondition('a', 'no'), ['source' => 'literal', 'value' => 'yes']),
    );

    expect(FormLogicValueResolver::resolve($form, ['b' => 'yes']))->toBeArray();
});

it('accepts zero as a value', function () {
    // `0` is falsy and is an ordinary thing to put in a number field. An
    // emptiness check written as `empty($value)` would drop it.
    $form = valueForm(
        withSetValue('discount', valueCondition('member', 'no'), ['source' => 'literal', 'value' => 0], ['type' => 'number']),
    );

    expect(FormLogicValueResolver::resolve($form, ['member' => 'no']))->toBe(['discount' => 0]);
});

it('survives a form with no properties at all', function () {
    expect(FormLogicValueResolver::resolve(valueForm(), []))->toBe([]);
});
