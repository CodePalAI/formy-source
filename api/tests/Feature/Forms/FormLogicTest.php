<?php

use Illuminate\Testing\Fluent\AssertableJson;

it('create form with logic', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'title',
                'name' => 'Name',
                'type' => 'title',
                'hidden' => false,
                'required' => true,
                'logic' => [
                    'conditions' => [
                        'operatorIdentifier' => 'and',
                        'children' => [
                            [
                                'identifier' => 'email',
                                'value' => [
                                    'operator' => 'is_empty',
                                    'property_meta' => [
                                        'id' => '93ea3198-353f-440b-8dc9-2ac9a7bee124',
                                        'type' => 'email',
                                    ],
                                    'value' => true,
                                ],
                            ],
                        ],
                    ],
                    'actions' => ['make-it-optional'],
                ],
            ],
        ],
    ]);

    $this->getJson(route('forms.show', $form->slug))
        ->assertSuccessful()
        ->assertJson(function (AssertableJson $json) use ($form) {
            return $json->where('id', $form->id)
                ->where('properties', function ($values) {
                    return count($values[0]['logic']) > 0;
                })
                ->etc();
        });

    // Should submit form
    $forData = ['93ea3198-353f-440b-8dc9-2ac9a7bee124' => ''];
    $this->postJson(route('forms.answer', $form->slug), $forData + ['expected_form_revision' => $form->definition_revision])
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form submission accepted for processing.',
            'processing_status' => 'accepted',
        ]);
});

it('create form with multi select logic', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'title',
                'name' => 'Name',
                'type' => 'title',
                'hidden' => false,
                'required' => false,
                'logic' => [
                    'conditions' => [
                        'operatorIdentifier' => 'and',
                        'children' => [
                            [
                                'identifier' => 'multi_select',
                                'value' => [
                                    'operator' => 'contains',
                                    'property_meta' => [
                                        'id' => '93ea3198-353f-440b-8dc9-2ac9a7bee124',
                                        'type' => 'multi_select',
                                    ],
                                    'value' => 'One',
                                ],
                            ],
                        ],
                    ],
                    'actions' => ['require-answer'],
                ],
            ],
        ],
    ]);

    $this->getJson(route('forms.show', $form->slug))
        ->assertSuccessful()
        ->assertJson(function (AssertableJson $json) use ($form) {
            return $json->where('id', $form->id)
                ->where('properties', function ($values) {
                    return count($values[0]['logic']) > 0;
                })
                ->etc();
        });

    // Should submit form
    $forData = ['93ea3198-353f-440b-8dc9-2ac9a7bee124' => ['One']];
    $this->postJson(route('forms.answer', $form->slug), $forData + ['expected_form_revision' => $form->definition_revision])
        ->assertStatus(422)
        ->assertJson([
            'message' => 'The Name field is required.',
            'errors' => [
                'title' => [
                    'The Name field is required.',
                ],
            ],
        ]);
});

it('preserves multi-select values during validation with logic conditions', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    // Create a form with a multi-select field and a text field that has logic based on the multi-select
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'multi_select_field',
                'name' => 'Multi Select Field',
                'type' => 'multi_select',
                'hidden' => false,
                'required' => true,
                'multi_select' => [
                    'options' => [
                        ['id' => 'option1', 'name' => 'Option 1'],
                        ['id' => 'option2', 'name' => 'Option 2'],
                        ['id' => 'option3', 'name' => 'Option 3']
                    ]
                ]
            ],
            [
                'id' => 'text_field',
                'name' => 'Text Field',
                'type' => 'text',
                'hidden' => false,
                'required' => false,
                'logic' => [
                    'conditions' => [
                        'operatorIdentifier' => 'and',
                        'children' => [
                            [
                                'identifier' => 'multi_select',
                                'value' => [
                                    'operator' => 'contains',
                                    'property_meta' => [
                                        'id' => 'multi_select_field',
                                        'type' => 'multi_select'
                                    ],
                                    'value' => 'Option 1'
                                ]
                            ]
                        ]
                    ],
                    'actions' => ['require-answer']
                ]
            ]
        ]
    ]);

    // Submit form data with multi-select values
    $formData = [
        'multi_select_field' => ['Option 1', 'Option 2']
    ];

    $response = $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision]);

    // The validation should fail because text_field is required when Option 1 is selected
    $response->assertStatus(422)
        ->assertJson([
            'message' => 'The Text Field field is required.',
            'errors' => [
                'text_field' => ['The Text Field field is required.']
            ]
        ]);

    // Check that the multi-select values were preserved in the validation data
    expect($response->json('errors.multi_select_field'))->toBeNull();
});

it('correctly handles multi-select values with complex form logic', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    // Create form with the specific fields from your example
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => '93c8ebe9-b1ba-42ce-841c-bf3b9be1ca4b',
                'name' => 'Which event would you like to join?',
                'type' => 'multi_select',
                'hidden' => false,
                'required' => true,
                'multi_select' => [
                    'options' => [
                        ['id' => 'Ashkelon Run (March 21)', 'name' => 'Ashkelon Run (March 21)'],
                        ['id' => 'Jerusalem Marathon (April 4)', 'name' => 'Jerusalem Marathon (April 4)'],
                        ['id' => 'Neither', 'name' => 'Neither']
                    ]
                ]
            ],
            [
                'id' => '0ca51469-6bda-40f4-831c-084f066643d7',
                'name' => 'Jerusalem Marathon - Run Options',
                'type' => 'select',
                'hidden' => true,
                'required' => false,
                'select' => [
                    'options' => [
                        ['id' => '10km (Most popular)', 'name' => '10km (Most popular)']
                    ]
                ],
                'logic' => [
                    'conditions' => [
                        'operatorIdentifier' => 'and',
                        'children' => [
                            [
                                'identifier' => '93c8ebe9-b1ba-42ce-841c-bf3b9be1ca4b',
                                'value' => [
                                    'operator' => 'contains',
                                    'property_meta' => [
                                        'id' => '93c8ebe9-b1ba-42ce-841c-bf3b9be1ca4b',
                                        'type' => 'multi_select'
                                    ],
                                    'value' => 'Jerusalem Marathon (April 4)'
                                ]
                            ]
                        ]
                    ],
                    'actions' => ['require-answer', 'show-block']
                ]
            ]
        ]
    ]);

    // Submit form data matching your payload
    $formData = [
        '93c8ebe9-b1ba-42ce-841c-bf3b9be1ca4b' => ['Jerusalem Marathon (April 4)'],
        '0ca51469-6bda-40f4-831c-084f066643d7' => '10km (Most popular)'
    ];

    $response = $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision]);

    // Should be successful since all required fields are filled
    $response->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form submission accepted for processing.',
            'processing_status' => 'accepted'
        ]);

    // Now let's verify the saved submission data
    $submission = $form->submissions()->first();
    expect($submission->data['93c8ebe9-b1ba-42ce-841c-bf3b9be1ca4b'])->toBe(['Jerusalem Marathon (April 4)']);
});

it('preserves multi-select values when building validation rules', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    // Create form with the exact fields from your real form
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => '93c8ebe9-b1ba-42ce-841c-bf3b9be1ca4b',
                'name' => 'Which event would you like to join?',
                'type' => 'multi_select',
                'required' => true,
                'multi_select' => [
                    'options' => [
                        ['id' => 'Jerusalem Marathon (April 4)', 'name' => 'Jerusalem Marathon (April 4)'],
                        ['id' => 'Ashkelon Run (March 21)', 'name' => 'Ashkelon Run (March 21)']
                    ]
                ]
            ],
            [
                'id' => '72565901-c345-427a-b988-0ce3de9ad9f4',
                'name' => 'Additional Days',
                'type' => 'multi_select',
                'required' => false,
                'multi_select' => [
                    'options' => [
                        ['id' => 'Thursday', 'name' => 'Thursday'],
                        ['id' => 'Sunday', 'name' => 'Sunday']
                    ]
                ],
                'logic' => [
                    'conditions' => [
                        'operatorIdentifier' => 'and',
                        'children' => [
                            [
                                'identifier' => '93c8ebe9-b1ba-42ce-841c-bf3b9be1ca4b',
                                'value' => [
                                    'operator' => 'contains',
                                    'property_meta' => [
                                        'id' => '93c8ebe9-b1ba-42ce-841c-bf3b9be1ca4b',
                                        'type' => 'multi_select'
                                    ],
                                    'value' => 'Ashkelon Run (March 21)'
                                ]
                            ]
                        ]
                    ],
                    'actions' => ['require-answer']
                ]
            ]
        ]
    ]);

    // Submit form data with Jerusalem Marathon
    $formData = [
        '93c8ebe9-b1ba-42ce-841c-bf3b9be1ca4b' => ['Jerusalem Marathon (April 4)']
    ];

    $response = $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision]);

    // Should be successful since Jerusalem Marathon doesn't require Additional Days
    $response->assertSuccessful();

    // Now try with Ashkelon Run which requires Additional Days
    $formData = [
        '93c8ebe9-b1ba-42ce-841c-bf3b9be1ca4b' => ['Ashkelon Run (March 21)']
    ];

    $response = $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision]);

    // Should fail because Additional Days is required when Ashkelon Run is selected
    $response->assertStatus(422)
        ->assertJson([
            'errors' => [
                '72565901-c345-427a-b988-0ce3de9ad9f4' => ['The Additional Days field is required.']
            ]
        ]);
});


it('can submit form with passed regex validation condition', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $targetField = collect($form->properties)->where('name', 'Email')->first();

    // Regex condition to check if email is from gmail.com domain
    $condition = [
        'actions' => [],
        'conditions' => [
            'operatorIdentifier' => 'and',
            'children' => [
                [
                    'identifier' => $targetField['id'],
                    'value' => [
                        'operator' => 'matches_regex',
                        'property_meta' => [
                            'id' => $targetField['id'],
                            'type' => 'text',
                        ],
                        'value' => '^[a-zA-Z0-9._%+-]+@gmail\.com$',
                    ],
                ],
            ],
        ],
    ];

    $submissionData = [];
    $validationMessage = 'Must be a Gmail address';

    $form->properties = collect($form->properties)->map(function ($property) use (&$submissionData, &$condition, &$validationMessage, $targetField) {
        if (in_array($property['name'], ['Name'])) {
            $property['validation'] = ['error_conditions' => $condition, 'error_message' => $validationMessage];
            $submissionData[$targetField['id']] = 'test@gmail.com';
        }
        return $property;
    })->toArray();

    $form->update();
    $formData = $this->generateFormSubmissionData($form, $submissionData);

    $response = $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision]);
    $response->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form submission accepted for processing.',
            'processing_status' => 'accepted',
        ]);
});

it('can not submit form with failed regex validation condition', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $targetField = collect($form->properties)->where('name', 'Email')->first();

    // Regex condition to check if email is from gmail.com domain
    $condition = [
        'actions' => [],
        'conditions' => [
            'operatorIdentifier' => 'and',
            'children' => [
                [
                    'identifier' => $targetField['id'],
                    'value' => [
                        'operator' => 'matches_regex',
                        'property_meta' => [
                            'id' => $targetField['id'],
                            'type' => 'text',
                        ],
                        'value' => '^[a-zA-Z0-9._%+-]+@gmail\.com$',
                    ],
                ],
            ],
        ],
    ];

    $submissionData = [];
    $validationMessage = 'Must be a Gmail address';

    $form->properties = collect($form->properties)->map(function ($property) use (&$submissionData, &$condition, &$validationMessage, $targetField) {
        if (in_array($property['name'], ['Name'])) {
            $property['validation'] = ['error_conditions' => $condition, 'error_message' => $validationMessage];
            $submissionData[$targetField['id']] = 'test@yahoo.com'; // Non-Gmail address should fail
        }
        return $property;
    })->toArray();

    $form->update();
    $formData = $this->generateFormSubmissionData($form, $submissionData);

    $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision])
        ->assertStatus(422)
        ->assertJson([
            'message' => $validationMessage,
        ]);
});

it('can submit form with does not match regex validation condition', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $targetField = collect($form->properties)->where('name', 'Email')->first();

    // Regex condition to check if email is NOT from gmail.com domain
    $condition = [
        'actions' => [],
        'conditions' => [
            'operatorIdentifier' => 'and',
            'children' => [
                [
                    'identifier' => $targetField['id'],
                    'value' => [
                        'operator' => 'does_not_match_regex',
                        'property_meta' => [
                            'id' => $targetField['id'],
                            'type' => 'text',
                        ],
                        'value' => '^[a-zA-Z0-9._%+-]+@gmail\.com$',
                    ],
                ],
            ],
        ],
    ];

    $submissionData = [];
    $validationMessage = 'Gmail addresses not allowed';

    $form->properties = collect($form->properties)->map(function ($property) use (&$submissionData, &$condition, &$validationMessage, $targetField) {
        if (in_array($property['name'], ['Name'])) {
            $property['validation'] = ['error_conditions' => $condition, 'error_message' => $validationMessage];
            $submissionData[$targetField['id']] = 'test@yahoo.com'; // Non-Gmail address should pass
        }
        return $property;
    })->toArray();

    $form->update();
    $formData = $this->generateFormSubmissionData($form, $submissionData);

    $response = $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision]);
    $response->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form submission accepted for processing.',
            'processing_status' => 'accepted',
        ]);
});

it('handles invalid regex patterns gracefully', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $targetField = collect($form->properties)->where('name', 'Email')->first();

    // Invalid regex pattern
    $condition = [
        'actions' => [],
        'conditions' => [
            'operatorIdentifier' => 'and',
            'children' => [
                [
                    'identifier' => $targetField['id'],
                    'value' => [
                        'operator' => 'matches_regex',
                        'property_meta' => [
                            'id' => $targetField['id'],
                            'type' => 'text',
                        ],
                        'value' => '[Invalid Regex)', // Invalid regex pattern
                    ],
                ],
            ],
        ],
    ];

    $submissionData = [];
    $validationMessage = 'Invalid regex pattern';

    $form->properties = collect($form->properties)->map(function ($property) use (&$submissionData, &$condition, &$validationMessage, $targetField) {
        if (in_array($property['name'], ['Name'])) {
            $property['validation'] = ['error_conditions' => $condition, 'error_message' => $validationMessage];
            $submissionData[$targetField['id']] = 'test@gmail.com';
        }
        return $property;
    })->toArray();

    $form->update();
    $formData = $this->generateFormSubmissionData($form, $submissionData);

    $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision])
        ->assertStatus(422)
        ->assertJson([
            'message' => $validationMessage,
        ]);
});

it('skips validation for fields hidden by logic conditions', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'title',
                'name' => 'Name',
                'type' => 'title',
                'hidden' => false,
                'required' => true,
                'logic' => [
                    'conditions' => [
                        'operatorIdentifier' => 'and',
                        'children' => [
                            [
                                'identifier' => 'email',
                                'value' => [
                                    'operator' => 'is_empty',
                                    'property_meta' => [
                                        'id' => 'email_field',
                                        'type' => 'email',
                                    ],
                                    'value' => true,
                                ],
                            ],
                        ],
                    ],
                    'actions' => ['hide-block'],
                ],
            ],
            [
                'id' => 'email_field',
                'name' => 'Email',
                'type' => 'email',
                'hidden' => false,
                'required' => false,
            ],
        ],
    ]);

    // Test when field should be hidden (email is empty)
    $formData = ['email_field' => '']; // Empty email
    $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision])
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form submission accepted for processing.',
            'processing_status' => 'accepted',
        ]);

    // Test when field should be visible (email is not empty)
    $formData = ['email_field' => 'test@example.com'];
    $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision])
        ->assertStatus(422)
        ->assertJson([
            'message' => 'The Name field is required.',
            'errors' => [
                'title' => [
                    'The Name field is required.',
                ],
            ],
        ]);
});

it('cannot submit form with failed exists_in_submissions validation condition', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $targetField = collect($form->properties)->where('name', 'Email')->first();

    // First set up the validation condition
    $condition = [
        'actions' => [],
        'conditions' => [
            'operatorIdentifier' => 'and',
            'children' => [
                [
                    'identifier' => $targetField['id'],
                    'value' => [
                        'operator' => 'exists_in_submissions',
                        'property_meta' => [
                            'id' => $targetField['id'],
                            'type' => 'text',
                        ],
                    ],
                ],
            ],
        ],
    ];

    $validationMessage = 'Email already exists in previous submissions';

    $form->properties = collect($form->properties)->map(function ($property) use ($condition, $validationMessage, $targetField) {
        if (in_array($property['name'], ['Name'])) {
            $property['validation'] = ['error_conditions' => $condition, 'error_message' => $validationMessage];
        }
        return $property;
    })->toArray();

    $form->update();

    $formData = [$targetField['id'] => 'existing@test.com'];

    $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision])
        ->assertStatus(422)
        ->assertJson([
            'message' => $validationMessage,
        ]);
});

it('cannot submit form with failed does_not_exist_in_submissions validation condition', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $targetField = collect($form->properties)->where('name', 'Email')->first();

    // First set up the validation condition
    $condition = [
        'actions' => [],
        'conditions' => [
            'operatorIdentifier' => 'and',
            'children' => [
                [
                    'identifier' => $targetField['id'],
                    'value' => [
                        'operator' => 'does_not_exist_in_submissions',
                        'property_meta' => [
                            'id' => $targetField['id'],
                            'type' => 'text',
                        ],
                    ],
                ],
            ],
        ],
    ];

    $validationMessage = 'Email already exists in previous submissions';

    $form->properties = collect($form->properties)->map(function ($property) use ($condition, $validationMessage, $targetField) {
        if (in_array($property['name'], ['Name'])) {
            $property['validation'] = ['error_conditions' => $condition, 'error_message' => $validationMessage];
        }
        return $property;
    })->toArray();

    $form->update();

    $formData = [$targetField['id'] => 'existing@test.com'];

    $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision])
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form submission accepted for processing.',
            'processing_status' => 'accepted',
        ]);

    $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision])
        ->assertStatus(422)
        ->assertJson([
            'message' => $validationMessage,
        ]);
});

/**
 * A form that refuses an email already used by another response.
 *
 * @return array{0: \App\Models\Forms\Form, 1: string, 2: string} the form, the email field id and the name field id
 */
function uniqueEmailForm($test, $user): array
{
    $workspace = $test->createUserWorkspace($user);
    $form = $test->createForm($user, $workspace, ['editable_submissions' => true]);
    $email = collect($form->properties)->where('name', 'Email')->first()['id'];
    $name = collect($form->properties)->where('name', 'Name')->first()['id'];
    $form->properties = collect($form->properties)->map(function ($property) use ($email) {
        if ($property['id'] === $email) {
            $property['validation'] = [
                'error_message' => 'Email already used',
                'error_conditions' => ['actions' => [], 'conditions' => ['operatorIdentifier' => 'and', 'children' => [[
                    'identifier' => $email,
                    'value' => ['operator' => 'does_not_exist_in_submissions', 'property_meta' => ['id' => $email, 'type' => 'text']],
                ]]]],
            ];
        }

        return $property;
    })->toArray();
    $form->update();

    return [$form->fresh(), $email, $name];
}

it('lets the owner edit a response under a not-already-submitted rule without changing its value', function () {
    $user = $this->actingAsUser();
    [$form, $email, $name] = uniqueEmailForm($this, $user);
    $this->postJson(route('forms.answer', $form->slug), [
        $email => 'dana@example.com', $name => 'Dana', 'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();
    $submission = $form->submissions()->latest('id')->firstOrFail();

    // The response's own stored email used to count as the duplicate.
    $this->putJson(route('open.forms.submissions.update', [$form->id, $submission->id]), [
        $email => 'dana@example.com', $name => 'Dana Cohen',
        'expected_form_revision' => $form->definition_revision,
        'expected_submission_revision' => $submission->submission_revision,
    ])->assertSuccessful();

    // Another response's value is still a duplicate.
    $this->postJson(route('forms.answer', $form->slug), [
        $email => 'dana@example.com', $name => 'Someone else', 'expected_form_revision' => $form->definition_revision,
    ])->assertStatus(422)->assertJson(['message' => 'Email already used']);
});

it('lets a respondent edit their own response under a not-already-submitted rule', function () {
    $user = $this->actingAsBusinessUser();
    [$form, $email, $name] = uniqueEmailForm($this, $user);
    $first = $this->postJson(route('forms.answer', $form->slug), [
        $email => 'dana@example.com', $name => 'Dana', 'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $this->postJson(route('forms.answer', $form->slug), [
        $email => 'dana@example.com', $name => 'Dana Cohen',
        'submission_id' => $first->json('submission_id'),
        'expected_submission_revision' => $first->json('submission_revision'),
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    expect($form->submissions()->count())->toBe(1)
        ->and($form->submissions()->first()->data[$name])->toBe('Dana Cohen');
});

it('can submit form with at_least_x_days_ago date logic condition when date is within range', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'date_field',
                'name' => 'Event Date',
                'type' => 'date',
                'hidden' => false,
                'required' => true,
            ],
            [
                'id' => 'title',
                'name' => 'Name',
                'type' => 'title',
                'hidden' => false,
                'required' => false,
                'logic' => [
                    'conditions' => [
                        'operatorIdentifier' => 'and',
                        'children' => [
                            [
                                'identifier' => 'date_field',
                                'value' => [
                                    'operator' => 'at_least_x_days_ago',
                                    'property_meta' => [
                                        'id' => 'date_field',
                                        'type' => 'date',
                                    ],
                                    'value' => '5',
                                ],
                            ],
                        ],
                    ],
                    'actions' => ['require-answer'],
                ],
            ],
        ],
    ]);

    // Test with a date that is 7 days before today (should trigger the logic)
    $testDate = now()->subDays(7)->format('Y-m-d');
    $formData = [
        'date_field' => $testDate,
        'title' => 'Required field filled',
    ];

    $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision])
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form submission accepted for processing.',
            'processing_status' => 'accepted',
        ]);
});

it('cannot submit form with at_least_x_days_ago date logic when required field is missing', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'date_field',
                'name' => 'Event Date',
                'type' => 'date',
                'hidden' => false,
                'required' => true,
            ],
            [
                'id' => 'title',
                'name' => 'Name',
                'type' => 'title',
                'hidden' => false,
                'required' => false,
                'logic' => [
                    'conditions' => [
                        'operatorIdentifier' => 'and',
                        'children' => [
                            [
                                'identifier' => 'date_field',
                                'value' => [
                                    'operator' => 'at_least_x_days_ago',
                                    'property_meta' => [
                                        'id' => 'date_field',
                                        'type' => 'date',
                                    ],
                                    'value' => '5',
                                ],
                            ],
                        ],
                    ],
                    'actions' => ['require-answer'],
                ],
            ],
        ],
    ]);

    // Test with a date that is 7 days before today but missing the required field
    $testDate = now()->subDays(7)->format('Y-m-d');
    $formData = [
        'date_field' => $testDate,
        // Missing 'title' field which should be required due to logic
    ];

    $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision])
        ->assertStatus(422)
        ->assertJson([
            'message' => 'The Name field is required.',
            'errors' => [
                'title' => [
                    'The Name field is required.',
                ],
            ],
        ]);
});

it('can submit form with at_least_x_days_from_now date logic condition when date is within range', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'date_field',
                'name' => 'Event Date',
                'type' => 'date',
                'hidden' => false,
                'required' => true,
            ],
            [
                'id' => 'title',
                'name' => 'Name',
                'type' => 'title',
                'hidden' => false,
                'required' => false,
                'logic' => [
                    'conditions' => [
                        'operatorIdentifier' => 'and',
                        'children' => [
                            [
                                'identifier' => 'date_field',
                                'value' => [
                                    'operator' => 'at_least_x_days_from_now',
                                    'property_meta' => [
                                        'id' => 'date_field',
                                        'type' => 'date',
                                    ],
                                    'value' => '5',
                                ],
                            ],
                        ],
                    ],
                    'actions' => ['require-answer'],
                ],
            ],
        ],
    ]);

    // Test with a date that is 7 days after today (should trigger the logic)
    $testDate = now()->addDays(7)->format('Y-m-d');
    $formData = [
        'date_field' => $testDate,
        'title' => 'Required field filled',
    ];

    $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision])
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form submission accepted for processing.',
            'processing_status' => 'accepted',
        ]);
});

it('cannot submit form with at_least_x_days_from_now date logic when required field is missing', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'date_field',
                'name' => 'Event Date',
                'type' => 'date',
                'hidden' => false,
                'required' => true,
            ],
            [
                'id' => 'title',
                'name' => 'Name',
                'type' => 'title',
                'hidden' => false,
                'required' => false,
                'logic' => [
                    'conditions' => [
                        'operatorIdentifier' => 'and',
                        'children' => [
                            [
                                'identifier' => 'date_field',
                                'value' => [
                                    'operator' => 'at_least_x_days_from_now',
                                    'property_meta' => [
                                        'id' => 'date_field',
                                        'type' => 'date',
                                    ],
                                    'value' => '5',
                                ],
                            ],
                        ],
                    ],
                    'actions' => ['require-answer'],
                ],
            ],
        ],
    ]);

    // Test with a date that is 7 days after today but missing the required field
    $testDate = now()->addDays(7)->format('Y-m-d');
    $formData = [
        'date_field' => $testDate,
        // Missing 'title' field which should be required due to logic
    ];

    $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision])
        ->assertStatus(422)
        ->assertJson([
            'message' => 'The Name field is required.',
            'errors' => [
                'title' => [
                    'The Name field is required.',
                ],
            ],
        ]);
});

it('can submit form with within_past_x_days date logic condition when date is within range', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'date_field',
                'name' => 'Event Date',
                'type' => 'date',
                'hidden' => false,
                'required' => true,
            ],
            [
                'id' => 'title',
                'name' => 'Name',
                'type' => 'title',
                'hidden' => false,
                'required' => false,
                'logic' => [
                    'conditions' => [
                        'operatorIdentifier' => 'and',
                        'children' => [
                            [
                                'identifier' => 'date_field',
                                'value' => [
                                    'operator' => 'within_past_x_days',
                                    'property_meta' => [
                                        'id' => 'date_field',
                                        'type' => 'date',
                                    ],
                                    'value' => '7',
                                ],
                            ],
                        ],
                    ],
                    'actions' => ['require-answer'],
                ],
            ],
        ],
    ]);

    // Test with a date that is 3 days before today (within the 7 day range - should trigger)
    $testDate = now()->subDays(3)->toDateString();
    $formData = [
        'date_field' => $testDate,
        'title' => 'Required field filled',
    ];

    $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision])
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form submission accepted for processing.',
            'processing_status' => 'accepted',
        ]);
});

it('cannot submit form with within_past_x_days date logic when date is outside range', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'date_field',
                'name' => 'Event Date',
                'type' => 'date',
                'hidden' => false,
                'required' => true,
            ],
            [
                'id' => 'title',
                'name' => 'Name',
                'type' => 'title',
                'hidden' => false,
                'required' => false,
                'logic' => [
                    'conditions' => [
                        'operatorIdentifier' => 'and',
                        'children' => [
                            [
                                'identifier' => 'date_field',
                                'value' => [
                                    'operator' => 'within_past_x_days',
                                    'property_meta' => [
                                        'id' => 'date_field',
                                        'type' => 'date',
                                    ],
                                    'value' => '7',
                                ],
                            ],
                        ],
                    ],
                    'actions' => ['require-answer'],
                ],
            ],
        ],
    ]);

    // Test with a date that is 10 days before today (outside the 7 day range - should NOT trigger)
    $testDate = now()->subDays(10)->toDateString();
    $formData = [
        'date_field' => $testDate,
        // No title field since logic should not trigger
    ];

    $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision])
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form submission accepted for processing.',
            'processing_status' => 'accepted',
        ]);
});


it('can submit form with within_next_x_days date logic condition when date is within range', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'date_field',
                'name' => 'Event Date',
                'type' => 'date',
                'hidden' => false,
                'required' => true,
            ],
            [
                'id' => 'title',
                'name' => 'Name',
                'type' => 'title',
                'hidden' => false,
                'required' => false,
                'logic' => [
                    'conditions' => [
                        'operatorIdentifier' => 'and',
                        'children' => [
                            [
                                'identifier' => 'date_field',
                                'value' => [
                                    'operator' => 'within_next_x_days',
                                    'property_meta' => [
                                        'id' => 'date_field',
                                        'type' => 'date',
                                    ],
                                    'value' => '7',
                                ],
                            ],
                        ],
                    ],
                    'actions' => ['require-answer'],
                ],
            ],
        ],
    ]);

    // Test with a date that is 3 days after today (within the 7 day range - should trigger)
    $testDate = now()->addDays(3)->toDateString();
    $formData = [
        'date_field' => $testDate,
        'title' => 'Required field filled',
    ];

    $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision])
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form submission accepted for processing.',
            'processing_status' => 'accepted',
        ]);
});

it('cannot submit form with within_next_x_days date logic when date is outside range', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'date_field',
                'name' => 'Event Date',
                'type' => 'date',
                'hidden' => false,
                'required' => true,
            ],
            [
                'id' => 'title',
                'name' => 'Name',
                'type' => 'title',
                'hidden' => false,
                'required' => false,
                'logic' => [
                    'conditions' => [
                        'operatorIdentifier' => 'and',
                        'children' => [
                            [
                                'identifier' => 'date_field',
                                'value' => [
                                    'operator' => 'within_next_x_days',
                                    'property_meta' => [
                                        'id' => 'date_field',
                                        'type' => 'date',
                                    ],
                                    'value' => '7',
                                ],
                            ],
                        ],
                    ],
                    'actions' => ['require-answer'],
                ],
            ],
        ],
    ]);

    // Test with a date that is 10 days after today (outside the 7 day range - should NOT trigger)
    $testDate = now()->addDays(10)->toDateString();
    $formData = [
        'date_field' => $testDate,
        // No title field since logic should not trigger
    ];

    $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision])
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form submission accepted for processing.',
            'processing_status' => 'accepted',
        ]);
});

it('validates within_past_x_days includes today', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'date_field',
                'name' => 'Event Date',
                'type' => 'date',
                'hidden' => false,
                'required' => true,
            ],
            [
                'id' => 'title',
                'name' => 'Name',
                'type' => 'title',
                'hidden' => false,
                'required' => false,
                'logic' => [
                    'conditions' => [
                        'operatorIdentifier' => 'and',
                        'children' => [
                            [
                                'identifier' => 'date_field',
                                'value' => [
                                    'operator' => 'within_past_x_days',
                                    'property_meta' => [
                                        'id' => 'date_field',
                                        'type' => 'date',
                                    ],
                                    'value' => '7',
                                ],
                            ],
                        ],
                    ],
                    'actions' => ['require-answer'],
                ],
            ],
        ],
    ]);

    // Test with today's date (should trigger since range includes today)
    $testDate = now()->toDateString();
    $formData = [
        'date_field' => $testDate,
        'title' => 'Required field filled',
    ];

    $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision])
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form submission accepted for processing.',
            'processing_status' => 'accepted',
        ]);
});

it('validates within_next_x_days includes today', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'date_field',
                'name' => 'Event Date',
                'type' => 'date',
                'hidden' => false,
                'required' => true,
            ],
            [
                'id' => 'title',
                'name' => 'Name',
                'type' => 'title',
                'hidden' => false,
                'required' => false,
                'logic' => [
                    'conditions' => [
                        'operatorIdentifier' => 'and',
                        'children' => [
                            [
                                'identifier' => 'date_field',
                                'value' => [
                                    'operator' => 'within_next_x_days',
                                    'property_meta' => [
                                        'id' => 'date_field',
                                        'type' => 'date',
                                    ],
                                    'value' => '7',
                                ],
                            ],
                        ],
                    ],
                    'actions' => ['require-answer'],
                ],
            ],
        ],
    ]);

    // Test with today's date (should trigger since range includes today)
    $testDate = now()->toDateString();
    $formData = [
        'date_field' => $testDate,
        'title' => 'Required field filled',
    ];

    $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision])
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form submission accepted for processing.',
            'processing_status' => 'accepted',
        ]);
});

it('validates date logic properly rejects invalid numeric condition values', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'date_field',
                'name' => 'Event Date',
                'type' => 'date',
                'hidden' => false,
                'required' => true,
            ],
            [
                'id' => 'title',
                'name' => 'Name',
                'type' => 'title',
                'hidden' => false,
                'required' => false,
                'logic' => [
                    'conditions' => [
                        'operatorIdentifier' => 'and',
                        'children' => [
                            [
                                'identifier' => 'date_field',
                                'value' => [
                                    'operator' => 'within_past_x_days',
                                    'property_meta' => [
                                        'id' => 'date_field',
                                        'type' => 'date',
                                    ],
                                    'value' => 'abc',
                                ],
                            ],
                        ],
                    ],
                    'actions' => ['require-answer'],
                ],
            ],
        ],
    ]);

    // With invalid condition value, logic should not trigger (returns false)
    // So the title field should NOT be required
    $testDate = now()->subDays(3)->toDateString();
    $formData = [
        'date_field' => $testDate,
        // No title field - logic should not trigger for invalid condition values
    ];

    $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision])
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Form submission accepted for processing.',
            'processing_status' => 'accepted',
        ]);
});

it('can submit a form whose show/hide logic rule was left half configured', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    // Saved straight to the model on purpose: FormPropertiesRule would reject
    // this shape today, but forms predating that rule still carry it, and it
    // used to take down the submit endpoint rather than simply not applying.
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
                'logic' => [
                    'conditions' => [
                        'operatorIdentifier' => 'and',
                        'children' => [
                            [
                                'identifier' => 'end_time',
                                'value' => [
                                    'operator' => 'before',
                                    'property_meta' => [
                                        'id' => 'end_time',
                                        'type' => 'date',
                                    ],
                                    // No `value`: the author never typed one.
                                ],
                            ],
                        ],
                    ],
                    'actions' => ['require-answer'],
                ],
            ],
        ],
    ]);

    // Previously an uncaught "Undefined array key" ErrorException out of
    // FormLogicPropertyResolver::isRequired() — a 500, not a validation error.
    $this->postJson(route('forms.answer', $form->slug), ['end_time' => '2026-01-01', 'expected_form_revision' => $form->definition_revision])
        ->assertSuccessful()
        ->assertJson(['type' => 'success']);
});

it('still applies a logic rule once its condition is finished', function () {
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
                'logic' => [
                    'conditions' => [
                        'operatorIdentifier' => 'and',
                        'children' => [
                            [
                                'identifier' => 'end_time',
                                'value' => [
                                    'operator' => 'before',
                                    'property_meta' => [
                                        'id' => 'end_time',
                                        'type' => 'date',
                                    ],
                                    'value' => '2026-06-01',
                                ],
                            ],
                        ],
                    ],
                    'actions' => ['require-answer'],
                ],
            ],
        ],
    ]);

    $this->postJson(route('forms.answer', $form->slug), ['end_time' => '2026-01-01', 'expected_form_revision' => $form->definition_revision])
        ->assertStatus(422)
        ->assertJsonValidationErrors(['return_time']);
});

/**
 * A form whose follow-up question only appears for a date in the coming week.
 * The browser decides with the respondent's calendar; the server has to agree,
 * or it requires a field the respondent was never shown.
 */
function comingWeekFollowUpForm($test, array $dateField = []): \App\Models\Forms\Form
{
    $user = $test->actingAsUser();
    $workspace = $test->createUserWorkspace($user);

    return $test->createForm($user, $workspace, [
        'properties' => [
            ['id' => 'visit_date', 'name' => 'Visit date', 'type' => 'date', 'hidden' => false, 'required' => true] + $dateField,
            [
                'id' => 'phone',
                'name' => 'Phone',
                'type' => 'text',
                'hidden' => true,
                'required' => true,
                'logic' => [
                    'conditions' => [
                        'operatorIdentifier' => 'and',
                        'children' => [[
                            'identifier' => 'visit_date',
                            'value' => [
                                'operator' => 'within_next_x_days',
                                'property_meta' => ['id' => 'visit_date', 'type' => 'date'],
                                'value' => '7',
                            ],
                        ]],
                    ],
                    'actions' => ['show-block'],
                ],
            ],
        ],
    ]);
}

it('does not require a hidden follow-up for a date the respondent picked past the window', function () {
    // 10:00 in Jerusalem. DateInput sends local midnight with its offset; on the
    // server's UTC clock 17 October read as the 16th, inside the window.
    \Carbon\Carbon::setTestNow(\Carbon\Carbon::parse('2026-10-09T07:00:00Z'));
    $form = comingWeekFollowUpForm($this);

    $this->postJson(route('forms.answer', $form->slug), [
        'visit_date' => '2026-10-17T00:00:00+03:00',
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $this->postJson(route('forms.answer', $form->slug), [
        'visit_date' => '2026-10-16T00:00:00+03:00',
        'expected_form_revision' => $form->definition_revision,
    ])->assertStatus(422)->assertJsonValidationErrors(['phone']);
});

it('accepts a date range answered against a relative date rule', function () {
    // The range reached strtotime() as an array and the submission died with a 500.
    $form = comingWeekFollowUpForm($this, ['date_range' => true]);

    $this->postJson(route('forms.answer', $form->slug), [
        'visit_date' => [now()->addDay()->toDateString() . 'T00:00:00+03:00', now()->addDays(3)->toDateString() . 'T00:00:00+03:00'],
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();
});
