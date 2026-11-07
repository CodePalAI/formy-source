<?php

it('cannot submit form with duplicate value when does_not_exist_in_submissions validation is used for select field', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'select_field',
                'name' => 'Country',
                'type' => 'select',
                'hidden' => false,
                'required' => false,
                'select' => [
                    'options' => [
                        ['id' => 'United States', 'name' => 'United States'],
                        ['id' => 'United Kingdom', 'name' => 'United Kingdom'],
                    ],
                ],
                'validation' => [
                    'error_conditions' => [
                        'actions' => [],
                        'conditions' => [
                            'operatorIdentifier' => 'and',
                            'children' => [
                                [
                                    'identifier' => 'select_field',
                                    'value' => [
                                        // Use does_not_exist to ensure uniqueness
                                        // Validation passes if value doesn't exist, fails if it does
                                        'operator' => 'does_not_exist_in_submissions',
                                        'property_meta' => [
                                            'id' => 'select_field',
                                            'type' => 'select',
                                        ],
                                    ],
                                ],
                            ],
                        ],
                    ],
                    'error_message' => 'This country has already been selected',
                ],
            ],
            [
                'id' => 'title',
                'name' => 'Name',
                'type' => 'title',
                'hidden' => false,
                'required' => false
            ],
        ],
    ]);

    // First, create an existing submission with the same value
    $form->submissions()->create([
        'data' => ['select_field' => 'United States'],
    ]);

    // Now try to submit the same value - should fail validation because value already exists
    $formData = [
        'select_field' => 'United States'
    ];
    $this->postJson(route('forms.answer', $form->slug), $formData)
        ->assertStatus(422)
        ->assertJson([
            'message' => 'This country has already been selected',
        ]);
});

it('cannot submit form with duplicate value when does_not_exist_in_submissions validation is used for date field', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'date_field',
                'name' => 'Event Date',
                'type' => 'date',
                'hidden' => false,
                'required' => false,
                'validation' => [
                    'error_conditions' => [
                        'actions' => [],
                        'conditions' => [
                            'operatorIdentifier' => 'and',
                            'children' => [
                                [
                                    'identifier' => 'date_field',
                                    'value' => [
                                        'operator' => 'does_not_exist_in_submissions',
                                        'property_meta' => [
                                            'id' => 'date_field',
                                            'type' => 'date',
                                        ],
                                    ],
                                ],
                            ],
                        ],
                    ],
                    'error_message' => 'This date has already been used',
                ],
            ],
            [
                'id' => 'title',
                'name' => 'Name',
                'type' => 'title',
                'hidden' => false,
                'required' => false
            ],
        ],
    ]);

    $testDate = now()->format('Y-m-d');

    // First, create an existing submission with the same date
    $form->submissions()->create([
        'data' => ['date_field' => $testDate],
    ]);

    // Now try to submit the same date - should fail validation because date already exists
    $formData = ['date_field' => $testDate];
    $this->postJson(route('forms.answer', $form->slug), $formData)
        ->assertStatus(422)
        ->assertJson([
            'message' => 'This date has already been used',
        ]);
});

it('cannot submit form with duplicate value when does_not_exist_in_submissions validation is used for multi_select field', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'multi_select_field',
                'name' => 'Interests',
                'type' => 'multi_select',
                'hidden' => false,
                'required' => false,
                'multi_select' => [
                    'options' => [
                        ['id' => 'sports', 'name' => 'Sports'],
                        ['id' => 'music', 'name' => 'Music'],
                        ['id' => 'reading', 'name' => 'Reading'],
                    ],
                ],
                'validation' => [
                    'error_conditions' => [
                        'actions' => [],
                        'conditions' => [
                            'operatorIdentifier' => 'and',
                            'children' => [
                                [
                                    'identifier' => 'multi_select_field',
                                    'value' => [
                                        'operator' => 'does_not_exist_in_submissions',
                                        'property_meta' => [
                                            'id' => 'multi_select_field',
                                            'type' => 'multi_select',
                                        ],
                                    ],
                                ],
                            ],
                        ],
                    ],
                    'error_message' => 'These interests have already been selected',
                ],
            ],
            [
                'id' => 'title',
                'name' => 'Name',
                'type' => 'title',
                'hidden' => false,
                'required' => false
            ],
        ],
    ]);

    // First, create an existing submission with the same values
    $form->submissions()->create([
        'data' => ['multi_select_field' => ['Sports', 'Music']],
    ]);

    // Now try to submit the same values - should fail validation because values already exist
    $formData = ['multi_select_field' => ['Sports', 'Music']];
    $this->postJson(route('forms.answer', $form->slug), $formData)
        ->assertStatus(422)
        ->assertJson([
            'message' => 'These interests have already been selected',
        ]);
});

it('cannot submit form with duplicate value when does_not_exist_in_submissions validation is used for rating field', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'rating_field',
                'name' => 'Rating',
                'type' => 'rating',
                'hidden' => false,
                'required' => false,
                'validation' => [
                    'error_conditions' => [
                        'actions' => [],
                        'conditions' => [
                            'operatorIdentifier' => 'and',
                            'children' => [
                                [
                                    'identifier' => 'rating_field',
                                    'value' => [
                                        'operator' => 'does_not_exist_in_submissions',
                                        'property_meta' => [
                                            'id' => 'rating_field',
                                            'type' => 'rating',
                                        ],
                                    ],
                                ],
                            ],
                        ],
                    ],
                    'error_message' => 'This rating value already exists',
                ]
            ],
            [
                'id' => 'title',
                'name' => 'Name',
                'type' => 'title',
                'hidden' => false,
                'required' => false
            ],
        ],
    ]);

    // First, create an existing submission with the same rating
    $form->submissions()->create([
        'data' => ['rating_field' => 5],
    ]);

    // Now try to submit the same rating - should fail validation because rating already exists
    $formData = ['rating_field' => 5];
    $this->postJson(route('forms.answer', $form->slug), $formData)
        ->assertStatus(422)
        ->assertJson([
            'message' => 'This rating value already exists',
        ]);
});

it('cannot submit form with duplicate value when does_not_exist_in_submissions validation is used for scale field', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'scale_field',
                'name' => 'Satisfaction Scale',
                'type' => 'scale',
                'hidden' => false,
                'required' => false,
                'validation' => [
                    'error_conditions' => [
                        'actions' => [],
                        'conditions' => [
                            'operatorIdentifier' => 'and',
                            'children' => [
                                [
                                    'identifier' => 'scale_field',
                                    'value' => [
                                        'operator' => 'does_not_exist_in_submissions',
                                        'property_meta' => [
                                            'id' => 'scale_field',
                                            'type' => 'scale',
                                        ],
                                    ],
                                ],
                            ],
                        ],
                    ],
                    'error_message' => 'This scale value already exists',
                ]
            ],
            [
                'id' => 'title',
                'name' => 'Name',
                'type' => 'title',
                'hidden' => false,
                'required' => false
            ],
        ],
    ]);

    // First, create an existing submission with the same scale value
    $form->submissions()->create([
        'data' => ['scale_field' => 7],
    ]);

    // Now try to submit the same scale value - should fail validation because it already exists
    $formData = ['scale_field' => 7];
    $this->postJson(route('forms.answer', $form->slug), $formData)
        ->assertStatus(422)
        ->assertJson([
            'message' => 'This scale value already exists',
        ]);
});

it('cannot submit form with duplicate value when does_not_exist_in_submissions validation is used for slider field', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'slider_field',
                'name' => 'Slider Value',
                'type' => 'slider',
                'hidden' => false,
                'required' => false,
                'validation' => [
                    'error_conditions' => [
                        'actions' => [],
                        'conditions' => [
                            'operatorIdentifier' => 'and',
                            'children' => [
                                [
                                    'identifier' => 'slider_field',
                                    'value' => [
                                        'operator' => 'does_not_exist_in_submissions',
                                        'property_meta' => [
                                            'id' => 'slider_field',
                                            'type' => 'slider',
                                        ],
                                    ],
                                ],
                            ],
                        ],
                    ],
                    'error_message' => 'This slider value already exists',
                ],
            ],
            [
                'id' => 'title',
                'name' => 'Name',
                'type' => 'title',
                'hidden' => false,
                'required' => false
            ],
        ],
    ]);

    // First, create an existing submission with the same slider value
    $form->submissions()->create([
        'data' => ['slider_field' => 50],
    ]);

    // Now try to submit the same slider value - should fail validation because it already exists
    $formData = ['slider_field' => 50];
    $this->postJson(route('forms.answer', $form->slug), $formData)
        ->assertStatus(422)
        ->assertJson([
            'message' => 'This slider value already exists',
        ]);
});

it('can submit form with does_not_exist_in_submissions validation condition for select field', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'select_field',
                'name' => 'Country',
                'type' => 'select',
                'hidden' => false,
                'required' => false,
                'select' => [
                    'options' => [
                        ['id' => 'United States', 'name' => 'United States'],
                        ['id' => 'United Kingdom', 'name' => 'United Kingdom'],
                    ],
                ],
                'validation' => [
                    'error_conditions' => [
                        'actions' => [],
                        'conditions' => [
                            'operatorIdentifier' => 'and',
                            'children' => [
                                [
                                    'identifier' => 'select_field',
                                    'value' => [
                                        'operator' => 'does_not_exist_in_submissions',
                                        'property_meta' => [
                                            'id' => 'select_field',
                                            'type' => 'select',
                                        ],
                                    ],
                                ],
                            ],
                        ],
                    ],
                    'error_message' => 'This country has already been selected',
                ],
            ],
            [
                'id' => 'title',
                'name' => 'Name',
                'type' => 'title',
                'hidden' => false,
                'required' => false
            ],
        ],
    ]);

    $formData = ['select_field' => 'United States', 'expected_form_revision' => $form->definition_revision];
    $this->postJson(route('forms.answer', $form->slug), $formData)
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form submission accepted for processing.',
        ]);
});

it('cannot submit form with duplicate value when does_not_exist_in_submissions validation is used for matrix field', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'matrix_field',
                'name' => 'Matrix',
                'type' => 'matrix',
                'hidden' => false,
                'required' => false,
                'rows' => ['Row 1', 'Row 2'],
                'columns' => ['Column 1', 'Column 2'],
                'validation' => [
                    'error_conditions' => [
                        'actions' => [],
                        'conditions' => [
                            'operatorIdentifier' => 'and',
                            'children' => [
                                [
                                    'identifier' => 'matrix_field',
                                    'value' => [
                                        'operator' => 'does_not_exist_in_submissions',
                                        'property_meta' => [
                                            'id' => 'matrix_field',
                                            'type' => 'matrix',
                                        ],
                                    ],
                                ],
                            ],
                        ],
                    ],
                    'error_message' => 'This matrix value already exists',
                ],
            ],
            [
                'id' => 'title',
                'name' => 'Name',
                'type' => 'title',
                'hidden' => false,
                'required' => false
            ],
        ],
    ]);

    // First, create an existing submission with the same matrix values
    $form->submissions()->create([
        'data' => [
            'matrix_field' => [
                'Row 1' => 'Column 1',
                'Row 2' => 'Column 2',
            ]
        ],
    ]);

    // Now try to submit the same values - should fail validation because values already exist
    $submissionData = [
        'matrix_field' => [
            'Row 1' => 'Column 1',
            'Row 2' => 'Column 2',
        ]
    ];
    $formData = $this->generateFormSubmissionData($form, $submissionData);
    $this->postJson(route('forms.answer', $form->slug), $formData)
        ->assertStatus(422)
        ->assertJson([
            'message' => 'This matrix value already exists',
        ]);
});

it('can submit a form whose validation rule was left half configured', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'end_time',
                'name' => 'End time',
                'type' => 'date',
                'hidden' => false,
                'required' => false,
            ],
            [
                'id' => 'return_time',
                'name' => 'Estimated return time',
                'type' => 'date',
                'hidden' => false,
                'required' => false,
                'validation' => [
                    'error_conditions' => [
                        'actions' => [],
                        'conditions' => [
                            'operatorIdentifier' => 'and',
                            'children' => [
                                [
                                    'identifier' => 'end_time',
                                    // The editor writes this the moment a field
                                    // is picked — no `value` key at all.
                                    'value' => [
                                        'operator' => 'before',
                                        'property_meta' => [
                                            'id' => 'end_time',
                                            'type' => 'date',
                                        ],
                                    ],
                                ],
                            ],
                        ],
                    ],
                    'error_message' => '',
                ],
            ],
        ],
    ]);

    $this->postJson(route('forms.answer', $form->slug), [
        'expected_form_revision' => $form->definition_revision,
        'end_time' => '2026-01-01 09:00',
        'return_time' => '2026-01-01 07:36',
    ])->assertSuccessful();
});

it('still enforces the finished half of a partially configured validation rule', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'code',
                'name' => 'Code',
                'type' => 'text',
                'hidden' => false,
                'required' => false,
            ],
            [
                'id' => 'note',
                'name' => 'Note',
                'type' => 'text',
                'hidden' => false,
                'required' => false,
                'validation' => [
                    'error_conditions' => [
                        'actions' => [],
                        'conditions' => [
                            'operatorIdentifier' => 'and',
                            'children' => [
                                [
                                    'identifier' => 'code',
                                    'value' => [
                                        'operator' => 'equals',
                                        'property_meta' => ['id' => 'code', 'type' => 'text'],
                                        'value' => 'ok',
                                    ],
                                ],
                                [
                                    'identifier' => 'note',
                                    'value' => [
                                        'operator' => 'equals',
                                        'property_meta' => ['id' => 'note', 'type' => 'text'],
                                    ],
                                ],
                            ],
                        ],
                    ],
                    'error_message' => 'Code must be ok',
                ],
            ],
        ],
    ]);

    $this->postJson(route('forms.answer', $form->slug), [
        'expected_form_revision' => $form->definition_revision,
        'code' => 'ok',
        'note' => 'anything',
    ])->assertSuccessful();

    $this->postJson(route('forms.answer', $form->slug), [
        'code' => 'nope',
        'note' => 'anything',
    ])->assertStatus(422)->assertJson(['message' => 'Code must be ok']);
});

/**
 * Two hours-only date fields where the second is validated against the first,
 * which is the rule the condition editor's field reference exists for. Custom
 * validation conditions describe when the field IS valid, and the referenced
 * field is stored as the same mention span a text condition uses.
 */
function timeRangeProperties(string $operator): array
{
    $fieldReference = '<span mention="true" mention-field-id="start_time" mention-field-name="Start time"'
        . ' mention-fallback="" contenteditable="false" class="mention-item">Start time</span>';

    return [
        [
            'id' => 'start_time',
            'name' => 'Start time',
            'type' => 'date',
            'time_only' => true,
            'hidden' => false,
            'required' => true,
        ],
        [
            'id' => 'end_time',
            'name' => 'End time',
            'type' => 'date',
            'time_only' => true,
            'hidden' => false,
            'required' => true,
            'validation' => [
                'error_conditions' => [
                    'actions' => [],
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
                                    'value' => $fieldReference,
                                ],
                            ],
                        ],
                    ],
                ],
                'error_message' => 'End time must be after start time',
            ],
        ],
    ];
}

it('accepts a submission where the end time is after the referenced start time', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['properties' => timeRangeProperties('after')]);

    $this->postJson(route('forms.answer', $form->slug), [
        'expected_form_revision' => $form->definition_revision,
        'start_time' => '09:30',
        'end_time' => '17:00',
    ])
        ->assertSuccessful()
        ->assertJson(['type' => 'success']);
});

it('rejects a submission where the end time is before the referenced start time', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['properties' => timeRangeProperties('after')]);

    $this->postJson(route('forms.answer', $form->slug), [
        'start_time' => '17:00',
        'end_time' => '09:30',
    ])
        ->assertStatus(422)
        ->assertJson(['message' => 'End time must be after start time']);
});

it('rejects a submission where the two referenced times are identical', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['properties' => timeRangeProperties('after')]);

    $this->postJson(route('forms.answer', $form->slug), [
        'expected_form_revision' => $form->definition_revision,
        'start_time' => '09:30',
        'end_time' => '09:30',
    ])
        ->assertStatus(422)
        ->assertJson(['message' => 'End time must be after start time']);
});

it('accepts identical times when the referencing rule allows the boundary', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['properties' => timeRangeProperties('on_or_after')]);

    $this->postJson(route('forms.answer', $form->slug), [
        'expected_form_revision' => $form->definition_revision,
        'start_time' => '09:30',
        'end_time' => '09:30',
    ])
        ->assertSuccessful()
        ->assertJson(['type' => 'success']);
});
