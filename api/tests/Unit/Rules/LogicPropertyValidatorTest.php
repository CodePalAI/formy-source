<?php

use App\Rules\PropertyValidators\LogicPropertyValidator;
use Tests\TestCase;

uses(TestCase::class);

describe('LogicPropertyValidator action validation', function () {
    it('passes with empty logic', function () {
        $validator = new LogicPropertyValidator();
        $context = ['properties' => []];
        $property = [
            'id' => 'title',
            'name' => 'Name',
            'type' => 'title',
            'hidden' => false,
            'required' => false,
            'logic' => [
                'conditions' => null,
                'actions' => [],
            ],
        ];
        $errors = $validator->validate($property, 0, $context);
        expect($errors)->toBeEmpty();
    });

    it('fails when hidden block has hide-block action', function () {
        $validator = new LogicPropertyValidator();
        $context = ['properties' => []];
        $property = [
            'id' => 'title',
            'name' => 'Name',
            'type' => 'title',
            'hidden' => true,
            'required' => false,
            'logic' => [
                'conditions' => [
                    'operatorIdentifier' => 'and',
                    'children' => [
                        [
                            'identifier' => 'title',
                            'value' => [
                                'operator' => 'equals',
                                'property_meta' => [
                                    'id' => 'title',
                                    'type' => 'text',
                                ],
                                'value' => 'TEST',
                            ],
                        ],
                    ],
                ],
                'actions' => ['hide-block'],
            ],
        ];
        $errors = $validator->validate($property, 0, $context);
        expect($errors)->toHaveKey('logic');
        expect($errors['logic'])->toContain('The logic actions for Name are not valid.');
    });

    it('fails when nf-text block has require-answer action', function () {
        $validator = new LogicPropertyValidator();
        $context = ['properties' => []];
        $property = [
            'id' => 'text',
            'name' => 'Custom Test',
            'type' => 'nf-text',
            'logic' => [
                'conditions' => [
                    'operatorIdentifier' => 'and',
                    'children' => [
                        [
                            'identifier' => 'title',
                            'value' => [
                                'operator' => 'equals',
                                'property_meta' => [
                                    'id' => 'title',
                                    'type' => 'text',
                                ],
                                'value' => 'TEST',
                            ],
                        ],
                    ],
                ],
                'actions' => ['require-answer'],
            ],
        ];
        $errors = $validator->validate($property, 0, $context);
        expect($errors)->toHaveKey('logic');
        expect($errors['logic'])->toContain('The logic actions for Custom Test are not valid.');
    });
});

describe('LogicPropertyValidator condition validation', function () {
    it('passes with valid conditions', function () {
        $validator = new LogicPropertyValidator();
        $context = ['properties' => []];
        $property = [
            'id' => 'title',
            'name' => 'Name',
            'type' => 'text',
            'hidden' => false,
            'required' => false,
            'logic' => [
                'conditions' => [
                    'operatorIdentifier' => 'and',
                    'children' => [
                        [
                            'identifier' => 'title',
                            'value' => [
                                'operator' => 'equals',
                                'property_meta' => [
                                    'id' => 'title',
                                    'type' => 'text',
                                ],
                                'value' => 'TEST',
                            ],
                        ],
                    ],
                ],
                'actions' => ['hide-block'],
            ],
        ];
        $errors = $validator->validate($property, 0, $context);
        expect($errors)->toBeEmpty();
    });

    it('passes with computed variable conditions', function () {
        $validator = new LogicPropertyValidator();
        $context = ['properties' => []];
        $property = [
            'id' => 'target',
            'name' => 'Target',
            'type' => 'text',
            'hidden' => false,
            'required' => false,
            'logic' => [
                'conditions' => [
                    'operatorIdentifier' => 'and',
                    'children' => [
                        [
                            'identifier' => 'cv_total',
                            'value' => [
                                'operator' => 'greater_than',
                                'property_meta' => [
                                    'id' => 'cv_total',
                                    'type' => 'computed',
                                ],
                                'value' => 100,
                            ],
                        ],
                    ],
                ],
                'actions' => ['hide-block'],
            ],
        ];

        $errors = $validator->validate($property, 0, $context);
        expect($errors)->toBeEmpty();
    });

    it('fails when condition value is missing', function () {
        $validator = new LogicPropertyValidator();
        $context = ['properties' => []];
        $property = [
            'id' => 'title',
            'name' => 'Name',
            'type' => 'text',
            'hidden' => false,
            'required' => false,
            'logic' => [
                'conditions' => [
                    'operatorIdentifier' => 'and',
                    'children' => [
                        [
                            'identifier' => 'title',
                            'value' => [
                                'operator' => 'starts_with',
                                'property_meta' => [
                                    'id' => 'title',
                                    'type' => 'text',
                                ],
                            ],
                        ],
                    ],
                ],
                'actions' => ['hide-block'],
            ],
        ];
        $errors = $validator->validate($property, 0, $context);
        expect($errors)->toHaveKey('logic');
        expect($errors['logic'])->toBe('The logic conditions for Name are not complete. Error detail(s): missing condition value');
    });

    it('fails when operator is missing', function () {
        $validator = new LogicPropertyValidator();
        $context = ['properties' => []];
        $property = [
            'id' => 'title',
            'name' => 'Name',
            'type' => 'text',
            'hidden' => false,
            'required' => false,
            'logic' => [
                'conditions' => [
                    'operatorIdentifier' => null,
                    'children' => [
                        [
                            'identifier' => 'title',
                            'value' => [
                                'operator' => 'starts_with',
                                'property_meta' => [
                                    'id' => 'title',
                                    'type' => 'text',
                                ],
                            ],
                        ],
                    ],
                ],
                'actions' => ['hide-block'],
            ],
        ];
        $errors = $validator->validate($property, 0, $context);
        expect($errors)->toHaveKey('logic');
        expect($errors['logic'])->toBe('The logic conditions for Name are not complete. Error detail(s): missing operator');
    });
});

describe('LogicPropertyValidator mention values', function () {
    function mentionValue(string $fieldId, string $fieldName): string
    {
        return '<span mention mention-field-id="' . $fieldId . '" mention-field-name="' . $fieldName . '" mention-fallback="">@' . $fieldName . '</span>';
    }

    it('accepts mention HTML as valid string condition value', function () {
        $validator = new LogicPropertyValidator();
        $context = ['properties' => []];
        $property = [
            'id' => 'title',
            'name' => 'Name',
            'type' => 'text',
            'hidden' => false,
            'required' => false,
            'logic' => [
                'conditions' => [
                    'operatorIdentifier' => 'and',
                    'children' => [
                        [
                            'identifier' => 'title',
                            'value' => [
                                'operator' => 'equals',
                                'property_meta' => [
                                    'id' => 'title',
                                    'type' => 'text',
                                ],
                                'value' => mentionValue('other_field', 'Other Field'),
                            ],
                        ],
                    ],
                ],
                'actions' => ['hide-block'],
            ],
        ];
        $errors = $validator->validate($property, 0, $context);
        expect($errors)->toBeEmpty();
    });

    it('accepts mention HTML as valid number condition value', function () {
        $validator = new LogicPropertyValidator();
        $context = ['properties' => []];
        $property = [
            'id' => 'num',
            'name' => 'Number',
            'type' => 'number',
            'hidden' => false,
            'required' => false,
            'logic' => [
                'conditions' => [
                    'operatorIdentifier' => 'and',
                    'children' => [
                        [
                            'identifier' => 'num',
                            'value' => [
                                'operator' => 'greater_than',
                                'property_meta' => [
                                    'id' => 'num',
                                    'type' => 'number',
                                ],
                                'value' => mentionValue('threshold', 'Threshold'),
                            ],
                        ],
                    ],
                ],
                'actions' => ['hide-block'],
            ],
        ];
        $errors = $validator->validate($property, 0, $context);
        expect($errors)->toBeEmpty();
    });

    it('accepts mention HTML for starts_with operator', function () {
        $validator = new LogicPropertyValidator();
        $context = ['properties' => []];
        $property = [
            'id' => 'title',
            'name' => 'Name',
            'type' => 'text',
            'hidden' => false,
            'required' => false,
            'logic' => [
                'conditions' => [
                    'operatorIdentifier' => 'and',
                    'children' => [
                        [
                            'identifier' => 'title',
                            'value' => [
                                'operator' => 'starts_with',
                                'property_meta' => [
                                    'id' => 'title',
                                    'type' => 'text',
                                ],
                                'value' => mentionValue('prefix_field', 'Prefix'),
                            ],
                        ],
                    ],
                ],
                'actions' => ['hide-block'],
            ],
        ];
        $errors = $validator->validate($property, 0, $context);
        expect($errors)->toBeEmpty();
    });

    /**
     * A date comparison against another field is stored as a mention span
     * rather than an ISO string, so the `expected_type: date` check has to let
     * it through — otherwise the form cannot be saved at all.
     */
    it('accepts a field reference as a date condition value', function (string $operator) {
        $validator = new LogicPropertyValidator();
        $context = ['properties' => []];
        $property = [
            'id' => 'end_time',
            'name' => 'End time',
            'type' => 'date',
            'time_only' => true,
            'hidden' => false,
            'required' => false,
            'validation' => [
                'error_conditions' => [
                    'conditions' => [
                        'operatorIdentifier' => 'and',
                        'children' => [
                            [
                                'identifier' => 'end_time',
                                'value' => [
                                    'operator' => $operator,
                                    'property_meta' => [
                                        'id' => 'end_time',
                                        'type' => 'date',
                                    ],
                                    'value' => mentionValue('start_time', 'Start time'),
                                ],
                            ],
                        ],
                    ],
                    'actions' => [],
                ],
                'error_message' => 'End time must be after start time',
            ],
        ];
        $errors = $validator->validate($property, 0, $context);
        expect($errors)->toBeEmpty();
    })->with(['equals', 'before', 'after', 'on_or_before', 'on_or_after']);
});

describe('LogicPropertyValidator operators without values', function () {
    it('passes for checkbox is_checked without value', function () {
        $validator = new LogicPropertyValidator();
        $context = ['properties' => []];
        $property = [
            'id' => 'checkbox1',
            'name' => 'Checkbox Field',
            'type' => 'checkbox',
            'logic' => [
                'conditions' => [
                    'operatorIdentifier' => 'and',
                    'children' => [
                        [
                            'identifier' => 'test-id',
                            'value' => [
                                'operator' => 'is_checked',
                                'property_meta' => [
                                    'id' => 'test-id',
                                    'type' => 'checkbox'
                                ]
                            ]
                        ]
                    ]
                ],
                'actions' => ['show-block']
            ]
        ];
        $errors = $validator->validate($property, 0, $context);
        expect($errors)->toBeEmpty();
    });

    it('passes for checkbox is_checked with value for backward compatibility', function () {
        $validator = new LogicPropertyValidator();
        $context = ['properties' => []];
        $property = [
            'id' => 'checkbox1',
            'name' => 'Checkbox Field',
            'type' => 'checkbox',
            'logic' => [
                'conditions' => [
                    'operatorIdentifier' => 'and',
                    'children' => [
                        [
                            'identifier' => 'test-id',
                            'value' => [
                                'operator' => 'is_checked',
                                'property_meta' => [
                                    'id' => 'test-id',
                                    'type' => 'checkbox'
                                ],
                                'value' => true
                            ]
                        ]
                    ]
                ],
                'actions' => ['show-block']
            ]
        ];
        $errors = $validator->validate($property, 0, $context);
        expect($errors)->toBeEmpty();
    });

    it('passes for checkbox is_not_checked without value', function () {
        $validator = new LogicPropertyValidator();
        $context = ['properties' => []];
        $property = [
            'id' => 'checkbox1',
            'name' => 'Checkbox Field',
            'type' => 'checkbox',
            'logic' => [
                'conditions' => [
                    'operatorIdentifier' => 'and',
                    'children' => [
                        [
                            'identifier' => 'test-id',
                            'value' => [
                                'operator' => 'is_not_checked',
                                'property_meta' => [
                                    'id' => 'test-id',
                                    'type' => 'checkbox'
                                ]
                            ]
                        ]
                    ]
                ],
                'actions' => ['show-block']
            ]
        ];
        $errors = $validator->validate($property, 0, $context);
        expect($errors)->toBeEmpty();
    });

    it('fails for invalid operator', function () {
        $validator = new LogicPropertyValidator();
        $context = ['properties' => []];
        $property = [
            'id' => 'checkbox1',
            'name' => 'Checkbox Field',
            'type' => 'checkbox',
            'logic' => [
                'conditions' => [
                    'operatorIdentifier' => 'and',
                    'children' => [
                        [
                            'identifier' => 'test-id',
                            'value' => [
                                'operator' => 'invalid_operator',
                                'property_meta' => [
                                    'id' => 'test-id',
                                    'type' => 'checkbox'
                                ]
                            ]
                        ]
                    ]
                ],
                'actions' => ['show-block']
            ]
        ];
        $errors = $validator->validate($property, 0, $context);
        expect($errors)->toHaveKey('logic');
        expect($errors['logic'])->toBe('The logic conditions for Checkbox Field are not complete. Error detail(s): configuration not found for condition operator');
    });
});

describe('LogicPropertyValidator skip-to-page action', function () {
    /**
     * A page break is the only block that owns a Next button, which is what a
     * skip departs from. Everything below is about refusing the two shapes
     * that would save as configured and then do nothing.
     */
    $rule = function (array $overrides = []): array {
        return array_merge([
            'id' => 'break-1',
            'name' => 'Page Break',
            'type' => 'nf-page-break',
            'hidden' => false,
            'required' => false,
            'logic' => array_merge([
                'conditions' => [
                    'operatorIdentifier' => 'and',
                    'children' => [
                        [
                            'identifier' => 'email',
                            'value' => [
                                'operator' => 'equals',
                                'property_meta' => ['id' => 'email', 'type' => 'text'],
                                'value' => 'yes',
                            ],
                        ],
                    ],
                ],
                'actions' => ['skip-to-page'],
            ], $overrides['logic'] ?? []),
        ], array_diff_key($overrides, ['logic' => null]));
    };

    it('accepts a page break that skips to another page', function () use ($rule) {
        $errors = (new LogicPropertyValidator())->validate(
            $rule(['logic' => ['skipTo' => 'break-2']]),
            0,
            ['properties' => []]
        );

        expect($errors)->toBeEmpty();
    });

    it('rejects a skip with no destination', function () use ($rule) {
        $errors = (new LogicPropertyValidator())->validate($rule(), 0, ['properties' => []]);

        expect($errors)->toHaveKey('logic');
        expect($errors['logic'])->toContain('needs a destination page');
    });

    it('rejects a skip on a block that is not a page break', function () use ($rule) {
        $errors = (new LogicPropertyValidator())->validate(
            $rule(['type' => 'text', 'logic' => ['skipTo' => 'break-2']]),
            0,
            ['properties' => []]
        );

        expect($errors)->toHaveKey('logic');
        expect($errors['logic'])->toContain('needs a destination page');
    });

    it('still accepts hide-block on a page break', function () use ($rule) {
        $errors = (new LogicPropertyValidator())->validate(
            $rule(['logic' => ['actions' => ['hide-block']]]),
            0,
            ['properties' => []]
        );

        expect($errors)->toBeEmpty();
    });

    it('rejects an action that does not exist', function () use ($rule) {
        $errors = (new LogicPropertyValidator())->validate(
            $rule(['logic' => ['actions' => ['teleport']]]),
            0,
            ['properties' => []]
        );

        expect($errors)->toHaveKey('logic');
    });
});

describe('LogicPropertyValidator set-value action', function () {
    $conditions = [
        'operatorIdentifier' => 'and',
        'children' => [
            [
                'identifier' => 'source',
                'value' => [
                    'operator' => 'equals',
                    'property_meta' => ['id' => 'source', 'type' => 'text'],
                    'value' => 'hospital',
                ],
            ],
        ],
    ];

    $rule = function (array $overrides = []) use ($conditions) {
        return array_merge([
            'id' => 'tag',
            'name' => 'Tag',
            'type' => 'text',
            'hidden' => false,
            'required' => false,
            'logic' => array_merge([
                'conditions' => $conditions,
                'actions' => ['set-value'],
                'setValue' => ['source' => 'literal', 'value' => 'medical'],
            ], $overrides['logic'] ?? []),
        ], array_diff_key($overrides, ['logic' => null]));
    };

    it('accepts a finished rule', function () use ($rule) {
        expect((new LogicPropertyValidator())->validate($rule(), 0, ['properties' => []]))->toBeEmpty();
    });

    it('accepts one on a hidden field, which is the whole point of it', function () use ($rule) {
        // Every other action is refused on a hidden field. Tagging a
        // submission without asking the respondent anything is the most common
        // reason to reach for this one, so it must survive that rule.
        $errors = (new LogicPropertyValidator())->validate(
            $rule(['hidden' => true]),
            0,
            ['properties' => []]
        );

        expect($errors)->toBeEmpty();
    });

    it('accepts one on a required field', function () use ($rule) {
        expect((new LogicPropertyValidator())->validate($rule(['required' => true]), 0, ['properties' => []]))
            ->toBeEmpty();
    });

    it('rejects a rule with no value chosen yet', function () use ($rule) {
        $errors = (new LogicPropertyValidator())->validate(
            $rule(['logic' => ['setValue' => ['source' => 'literal', 'value' => null]]]),
            0,
            ['properties' => []]
        );

        expect($errors)->toHaveKey('logic');
        expect($errors['logic'])->toContain('needs a value to fill in');
    });

    it('rejects a copy rule with no source field chosen yet', function () use ($rule) {
        $errors = (new LogicPropertyValidator())->validate(
            $rule(['logic' => ['setValue' => ['source' => 'field', 'fieldId' => null]]]),
            0,
            ['properties' => []]
        );

        expect($errors)->toHaveKey('logic');
    });

    it('rejects one on a field that cannot hold a typed answer', function () use ($rule) {
        $errors = (new LogicPropertyValidator())->validate(
            $rule(['type' => 'files']),
            0,
            ['properties' => []]
        );

        expect($errors)->toHaveKey('logic');
        expect($errors['logic'])->toContain('fields that hold a typed answer');
    });

    it('accepts it alongside another action', function () use ($rule) {
        $errors = (new LogicPropertyValidator())->validate(
            $rule(['logic' => ['actions' => ['hide-block', 'set-value']]]),
            0,
            ['properties' => []]
        );

        expect($errors)->toBeEmpty();
    });
});
