<?php

use App\Http\Resources\FormResource;
use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;

function referencedSelectProperties(): array
{
    return [
        [
            'id' => 'source_question',
            'name' => 'Source question',
            'type' => 'select',
            'hidden' => false,
            'required' => false,
            'allow_creation' => false,
            'select' => [
                'options' => [
                    ['id' => 'yes', 'name' => 'Yes'],
                    ['id' => 'no', 'name' => 'No'],
                ],
            ],
        ],
        [
            'id' => 'dependent_question',
            'name' => 'Dependent question',
            'type' => 'text',
            'hidden' => false,
            'required' => false,
            'logic' => [
                'conditions' => [
                    'operatorIdentifier' => 'and',
                    'children' => [[
                        'identifier' => 'source_question',
                        'value' => [
                            'operator' => 'equals',
                            'property_meta' => ['id' => 'source_question', 'type' => 'select'],
                            'value' => 'Yes',
                        ],
                    ]],
                ],
                'actions' => ['hide-block'],
            ],
        ],
    ];
}

function referenceValidationStorePayload(User $user, Workspace $workspace, array $properties): array
{
    $skeleton = (new FormResource(test()->makeForm($user, $workspace)))->toArray(request());

    return array_merge($skeleton, [
        'workspace_id' => $workspace->id,
        'properties' => $properties,
    ]);
}

function referenceValidationUpdatePayload(Form $form, array $properties): array
{
    return array_replace(formDefinitionWriteData($form), [
        'properties' => $properties,
    ]);
}

it('refuses changing a referenced select to multi select with a per-block logic error', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => referencedSelectProperties(),
    ]);
    $properties = $form->properties;
    $properties[0]['type'] = 'multi_select';
    unset($properties[0]['select']);
    $properties[0]['multi_select'] = [
        'options' => [
            ['id' => 'yes', 'name' => 'Yes'],
            ['id' => 'no', 'name' => 'No'],
        ],
    ];

    $response = $this->putJson(
        route('open.forms.update', $form),
        referenceValidationUpdatePayload($form, $properties),
    );

    $response->assertStatus(422)
        ->assertJsonValidationErrors(['properties', 'properties.1.logic']);

    expect($response->json('errors')['properties.1.logic'][0] ?? null)
        ->toBe(trans('messages.form.form_definition_reference_errors.logic_reference_invalid_named', [
            'name' => 'Source question',
        ]));
});

it('refuses deleting a referenced field with a per-block logic error', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => referencedSelectProperties(),
    ]);
    $properties = [$form->properties[1]];

    $response = $this->putJson(
        route('open.forms.update', $form),
        referenceValidationUpdatePayload($form, $properties),
    );

    $response->assertStatus(422)
        ->assertJsonValidationErrors(['properties', 'properties.0.logic']);

    expect($response->json('errors')['properties.0.logic'][0] ?? null)
        ->toBe(trans('messages.form.form_definition_reference_errors.logic_reference_invalid_named', [
            'name' => 'Source question',
        ]));
});

it('refuses creating a form with logic that references a nonexistent field', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $properties = referencedSelectProperties();
    $properties[1]['logic']['conditions']['children'][0]['value']['property_meta']['id'] = 'missing_question';
    $properties[1]['logic']['conditions']['children'][0]['identifier'] = 'missing_question';

    $response = $this->postJson(
        route('open.forms.store'),
        referenceValidationStorePayload($user, $workspace, $properties),
    );

    $response->assertStatus(422)
        ->assertJsonValidationErrors(['properties', 'properties.1.logic']);

    expect($response->json('errors')['properties.1.logic'][0] ?? null)
        ->toBe(trans('messages.form.form_definition_reference_errors.logic_reference_invalid', [
            'id' => 'missing_question',
        ]));
});

it('allows a valid save with existing logic references', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => referencedSelectProperties(),
    ]);

    $this->putJson(
        route('open.forms.update', $form),
        array_replace(referenceValidationUpdatePayload($form, $form->properties), [
            'title' => 'Updated title',
        ]),
    )
        ->assertSuccessful()
        ->assertJsonMissingPath('errors');
});

it('names a skip rule whose page was deleted instead of blaming the display conditions', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    [$source, $dependent] = referencedSelectProperties();
    $pageBreak = [
        'id' => 'page_break_1',
        'name' => 'Page 2',
        'type' => 'nf-page-break',
        'hidden' => false,
        'logic' => array_replace($dependent['logic'], ['actions' => ['skip-to-page'], 'skipTo' => 'deleted_page_break']),
    ];
    unset($dependent['logic']);
    $properties = [$source, $pageBreak, $dependent];

    $response = $this->postJson(
        route('open.forms.store'),
        referenceValidationStorePayload($user, $workspace, $properties),
    );

    $response->assertStatus(422)
        ->assertJsonValidationErrors(['properties', 'properties.1.logic']);

    expect($response->json('errors')['properties.1.logic'][0] ?? null)
        ->toBe(trans('messages.form.form_definition_reference_errors.logic_page_invalid'));
});
