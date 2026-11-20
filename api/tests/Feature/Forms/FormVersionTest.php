<?php

use App\Models\Forms\FormVersion;

it('records a version on form update and lists it', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['title' => 'Original title']);

    $payload = array_merge($form->toArray(), ['title' => 'Updated title', 'expected_revision' => $form->definition_revision]);
    $this->putJson(route('open.forms.update', $form), $payload)->assertSuccessful();

    expect(FormVersion::where('form_id', $form->id)->count())->toBe(1);

    $this->getJson(route('open.workspaces.form.versions', [$workspace, $form]))
        ->assertSuccessful()
        ->assertJsonCount(1)
        ->assertJsonPath('0.title', 'Original title');
});

it('restores a previous version', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['title' => 'Original title']);

    $response = $this->putJson(route('open.forms.update', $form), array_merge($form->toArray(), ['title' => 'Updated title', 'expected_revision' => $form->definition_revision]))
        ->assertSuccessful();

    $version = FormVersion::where('form_id', $form->id)->firstOrFail();

    $this->postJson(route('open.workspaces.form.versions.restore', [$workspace, $form, $version]), ['expected_revision' => $response->json('definition_revision')])
        ->assertSuccessful()
        ->assertJsonPath('form.title', 'Original title');
    expect($form->fresh()->definition_revision)->toBe(3)
        ->and($version->definition_revision)->toBe(1);
});

it('blocks free workspaces from version history', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->getJson(route('open.workspaces.form.versions', [$workspace, $form]))->assertForbidden();
});
