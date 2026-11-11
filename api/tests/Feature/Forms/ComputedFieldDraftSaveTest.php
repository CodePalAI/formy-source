<?php

/**
 * A computed field is added to the form before the user has had a chance to
 * write its formula, and the editor autosaves right away. An empty formula is
 * therefore a legitimate "not configured yet" state: the form must save, and
 * the resolver already skips such fields at submission time.
 */

it('saves a form with a computed field that has no formula yet', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $payload = array_merge(formDefinitionWriteData($form), [
        'properties' => [
            ['id' => 'amount', 'name' => 'Amount', 'type' => 'number', 'hidden' => false, 'required' => false],
            ['id' => 'total', 'name' => 'Total', 'type' => 'computed', 'hidden' => false, 'required' => false, 'formula' => ''],
        ],
    ]);

    $this->putJson(route('open.forms.update', $form->id), $payload)->assertStatus(200);

    expect($form->fresh()->properties[1]['formula'] ?? '')->toBe('');
});

it('saves a computed field in time-difference mode without an explicit formula', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $payload = array_merge(formDefinitionWriteData($form), [
        'properties' => [
            ['id' => 'start', 'name' => 'Start', 'type' => 'date', 'hidden' => false, 'required' => false],
            ['id' => 'end', 'name' => 'End', 'type' => 'date', 'hidden' => false, 'required' => false],
            [
                'id' => 'duration',
                'name' => 'Duration',
                'type' => 'computed',
                'hidden' => false,
                'required' => false,
                'mode' => 'time_difference',
                'from_field' => 'start',
                'to_field' => 'end',
            ],
        ],
    ]);

    $this->putJson(route('open.forms.update', $form->id), $payload)->assertStatus(200);
});

it('still rejects a computed formula longer than the cap', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $payload = array_merge(formDefinitionWriteData($form), [
        'properties' => [
            ['id' => 'amount', 'name' => 'Amount', 'type' => 'number', 'hidden' => false, 'required' => false],
            [
                'id' => 'total',
                'name' => 'Total',
                'type' => 'computed',
                'hidden' => false,
                'required' => false,
                'formula' => str_repeat('1+', 700),
            ],
        ],
    ]);

    $this->putJson(route('open.forms.update', $form->id), $payload)->assertStatus(422);
});
