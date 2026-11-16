<?php

use App\Rules\PropertyValidators\LogicPropertyValidator;
use App\Service\Forms\FormLogicConditionChecker;

/**
 * Builds a condition tree nested $depth groups deep.
 */
function nestedConditions(int $depth): array
{
    $node = [
        'identifier' => 'field_a',
        'value' => [
            'operator' => 'equals',
            'property_meta' => ['id' => 'field_a', 'type' => 'text'],
            'value' => 'yes',
        ],
    ];

    for ($i = 0; $i < $depth; $i++) {
        $node = [
            'operatorIdentifier' => 'and',
            'children' => [$node],
        ];
    }

    return $node;
}

it('evaluates a reasonably nested condition tree', function () {
    $conditions = nestedConditions(5);

    expect(FormLogicConditionChecker::conditionsMet($conditions, ['field_a' => 'yes']))->toBeTrue();
    expect(FormLogicConditionChecker::conditionsMet($conditions, ['field_a' => 'no']))->toBeFalse();
});

it('refuses to recurse into a tree deep enough to overflow the stack', function () {
    // This runs on every public form render. Without the cap one crafted
    // definition takes the form offline for real respondents.
    $conditions = nestedConditions(5000);

    $start = microtime(true);
    $result = FormLogicConditionChecker::conditionsMet($conditions, ['field_a' => 'yes']);

    expect($result)->toBeFalse();
    expect(microtime(true) - $start)->toBeLessThan(2.0);
});

it('reports the depth limit to the form owner at save time', function () {
    $errors = (new LogicPropertyValidator())->validate([
        'id' => 'field_b',
        'name' => 'שדה',
        'type' => 'text',
        'logic' => [
            'conditions' => nestedConditions(FormLogicConditionChecker::MAX_CONDITION_DEPTH + 2),
            'actions' => ['hide-block'],
        ],
    ], 0, []);

    expect($errors)->toHaveKey('logic');
    expect($errors['logic'])->toContain(trans('validation.form_property_logic.errors.conditions_too_deep', [
        'max' => FormLogicConditionChecker::MAX_CONDITION_DEPTH,
    ]));
});

it('accepts a tree sitting exactly on the depth limit', function () {
    $errors = (new LogicPropertyValidator())->validate([
        'id' => 'field_b',
        'name' => 'שדה',
        'type' => 'text',
        'logic' => [
            'conditions' => nestedConditions(FormLogicConditionChecker::MAX_CONDITION_DEPTH - 1),
            'actions' => ['hide-block'],
        ],
    ], 0, []);

    expect($errors)->toBe([]);
});

it('caps the total number of conditions on one field', function () {
    $children = [];
    for ($i = 0; $i < FormLogicConditionChecker::MAX_CONDITION_COUNT + 10; $i++) {
        $children[] = [
            'identifier' => 'field_a',
            'value' => [
                'operator' => 'equals',
                'property_meta' => ['id' => 'field_a', 'type' => 'text'],
                'value' => 'yes',
            ],
        ];
    }

    $errors = (new LogicPropertyValidator())->validate([
        'id' => 'field_b',
        'name' => 'שדה',
        'type' => 'text',
        'logic' => [
            'conditions' => ['operatorIdentifier' => 'and', 'children' => $children],
            'actions' => ['hide-block'],
        ],
    ], 0, []);

    expect($errors)->toHaveKey('logic');
    expect($errors['logic'])->toContain(trans('validation.form_property_logic.errors.too_many_conditions', [
        'max' => FormLogicConditionChecker::MAX_CONDITION_COUNT,
    ]));
});

it('reports one error for an over-sized tree rather than thousands', function () {
    $errors = (new LogicPropertyValidator())->validate([
        'id' => 'field_b',
        'name' => 'שדה',
        'type' => 'text',
        'logic' => [
            'conditions' => nestedConditions(500),
            'actions' => ['hide-block'],
        ],
    ], 0, []);

    expect(mb_substr_count($errors['logic'] ?? '', 'max') < 5)->toBeTrue();
});

it('does not leak the condition count between two validated properties', function () {
    $validator = new LogicPropertyValidator();

    $property = [
        'id' => 'field_b',
        'name' => 'שדה',
        'type' => 'text',
        'logic' => [
            'conditions' => nestedConditions(3),
            'actions' => ['hide-block'],
        ],
    ];

    // The counter is instance state, and the same instance validates every
    // field on the form. Without a reset, field 40 fails because fields 1-39
    // used up the budget.
    for ($i = 0; $i < 60; $i++) {
        expect($validator->validate($property, $i, []))->toBe([]);
    }
});

it('accepts an Israeli date pattern in a condition without complaining', function () {
    $errors = (new LogicPropertyValidator())->validate([
        'id' => 'field_b',
        'name' => 'תאריך',
        'type' => 'text',
        'logic' => [
            'conditions' => [
                'operatorIdentifier' => 'and',
                'children' => [[
                    'identifier' => 'field_a',
                    'value' => [
                        'operator' => 'matches_regex',
                        'property_meta' => ['id' => 'field_a', 'type' => 'text'],
                        'value' => '^\d{2}/\d{2}/\d{4}$',
                    ],
                ]],
            ],
            'actions' => ['hide-block'],
        ],
    ], 0, []);

    expect($errors)->toBe([]);
});

it('still rejects a regex that cannot compile', function () {
    $errors = (new LogicPropertyValidator())->validate([
        'id' => 'field_b',
        'name' => 'תאריך',
        'type' => 'text',
        'logic' => [
            'conditions' => [
                'operatorIdentifier' => 'and',
                'children' => [[
                    'identifier' => 'field_a',
                    'value' => [
                        'operator' => 'matches_regex',
                        'property_meta' => ['id' => 'field_a', 'type' => 'text'],
                        'value' => '^[a-',
                    ],
                ]],
            ],
            'actions' => ['hide-block'],
        ],
    ], 0, []);

    expect($errors)->toHaveKey('logic');
    expect($errors['logic'])->toContain(trans('validation.form_property_logic.errors.invalid_regex_pattern'));
});

it('runs a date-format condition end to end the way a respondent would hit it', function () {
    $conditions = [
        'operatorIdentifier' => 'and',
        'children' => [[
            'identifier' => 'birthday',
            'value' => [
                'operator' => 'matches_regex',
                'property_meta' => ['id' => 'birthday', 'type' => 'text'],
                'value' => '^\d{2}/\d{2}/\d{4}$',
            ],
        ]],
    ];

    expect(FormLogicConditionChecker::conditionsMet($conditions, ['birthday' => '07/03/2026']))->toBeTrue();
    expect(FormLogicConditionChecker::conditionsMet($conditions, ['birthday' => '7 March']))->toBeFalse();
});

it('rejects a form whose fields reuse an id', function () {
    $user = \App\Models\User::factory()->create();
    $workspace = createUserWorkspace($user);
    $form = createForm($user, $workspace);

    $this->actingAs($user)
        ->putJson(route('open.forms.update', $form->id), [
            'expected_revision' => $form->definition_revision,
            'title' => 'טופס',
            'workspace_id' => $workspace->id,
            'visibility' => 'public',
            'properties' => [
                ['id' => 'same_id', 'name' => 'שם מלא', 'type' => 'text'],
                ['id' => 'same_id', 'name' => 'טלפון', 'type' => 'text'],
            ],
        ])
        ->assertStatus(422)
        ->assertJsonValidationErrors(['properties.1.id']);
});

it('names the offending field so the owner knows which one to change', function () {
    $user = \App\Models\User::factory()->create();
    $workspace = createUserWorkspace($user);
    $form = createForm($user, $workspace);

    $response = $this->actingAs($user)
        ->putJson(route('open.forms.update', $form->id), [
            'expected_revision' => $form->definition_revision,
            'title' => 'טופס',
            'workspace_id' => $workspace->id,
            'visibility' => 'public',
            'properties' => [
                ['id' => 'same_id', 'name' => 'שם מלא', 'type' => 'text'],
                ['id' => 'same_id', 'name' => 'טלפון', 'type' => 'text'],
            ],
        ]);

    expect($response->json('errors.properties\\.1\\.id.0') ?? implode(' ', \Illuminate\Support\Arr::flatten($response->json('errors'))))
        ->toContain('טלפון');
});

it('accepts a form whose fields all have distinct ids', function () {
    $rule = new \App\Rules\FormPropertiesRule();
    $failed = false;
    $rule->validate('properties', [
        ['id' => 'field_one', 'name' => 'שם מלא', 'type' => 'text'],
        ['id' => 'field_two', 'name' => 'טלפון', 'type' => 'text'],
    ], function () use (&$failed) {
        $failed = true;
    });

    expect($failed)->toBeFalse();
});

it('does not treat missing ids as colliding with each other', function () {
    // Blank ids are a different problem with a different message; reporting
    // them as duplicates would send the owner looking for the wrong thing.
    $rule = new \App\Rules\FormPropertiesRule();
    $failed = false;
    $rule->validate('properties', [
        ['name' => 'שדה א', 'type' => 'text'],
        ['name' => 'שדה ב', 'type' => 'text'],
    ], function () use (&$failed) {
        $failed = true;
    });

    expect($failed)->toBeFalse();
});
