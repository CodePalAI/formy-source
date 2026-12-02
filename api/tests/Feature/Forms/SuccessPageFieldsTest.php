<?php

test('form persists success page template and cta fields', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->putJson(route('open.forms.update', $form->id), array_merge(formDefinitionWriteData($form), [
        'success_template' => 'celebration',
        'success_cta_text' => 'חזרה לאתר',
        'success_cta_url' => 'https://example.co.il/welcome',
    ]))->assertStatus(200);

    $fresh = $form->fresh();
    expect($fresh->success_template)->toBe('celebration');
    expect($fresh->success_cta_text)->toBe('חזרה לאתר');
    expect($fresh->success_cta_url)->toBe('https://example.co.il/welcome');
});

test('success page fields are exposed in the public form resource', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'success_template' => 'minimal',
        'success_cta_text' => 'Download guide',
        'success_cta_url' => 'https://example.co.il/guide.pdf',
    ]);

    $this->getJson(route('forms.show', $form->slug))
        ->assertStatus(200)
        ->assertJsonPath('success_template', 'minimal')
        ->assertJsonPath('success_cta_text', 'Download guide')
        ->assertJsonPath('success_cta_url', 'https://example.co.il/guide.pdf');
});

test('form rejects an unknown success template value', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->putJson(route('open.forms.update', $form->id), array_merge(formDefinitionWriteData($form), [
        'success_template' => 'not-a-real-template',
    ]))->assertStatus(422)
        ->assertJsonValidationErrors('success_template');
});

test('form accepts null success cta fields', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->putJson(route('open.forms.update', $form->id), array_merge(formDefinitionWriteData($form), [
        'success_template' => 'classic',
        'success_cta_text' => null,
        'success_cta_url' => null,
    ]))->assertStatus(200);

    $fresh = $form->fresh();
    expect($fresh->success_template)->toBe('classic');
    expect($fresh->success_cta_text)->toBeNull();
    expect($fresh->success_cta_url)->toBeNull();
});
