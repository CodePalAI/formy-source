<?php

use App\Http\Resources\FormResource;
use App\Models\Forms\Form;

it('preserves browser-saving configuration but not submissions when duplicating a form', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $properties = [
        ['id' => 'name', 'name' => 'Name', 'type' => 'text', 'remember_on_device' => true],
        ['id' => 'email', 'name' => 'Email', 'type' => 'email', 'remember_on_device' => false],
        ['id' => 'phone', 'name' => 'Phone', 'type' => 'phone_number'],
    ];
    $form = $this->createForm($user, $workspace, ['properties' => $properties]);
    $submission = $form->submissions()->create(['status' => 'completed', 'data' => ['name' => 'Historical answer']]);

    $response = $this->postJson(route('open.forms.duplicate', $form->id), ['expected_revision' => $form->definition_revision])
        ->assertSuccessful()
        ->assertJsonPath('new_form.properties', $properties);
    $copy = Form::findOrFail($response->json('new_form.id'));
    expect($copy->id)->not->toBe($form->id)
        ->and($copy->properties)->toBe($properties)
        ->and($copy->submissions()->count())->toBe(0)
        ->and($form->fresh()->properties)->toBe($properties)
        ->and($submission->fresh()->data)->toBe(['name' => 'Historical answer']);
});

it('allows disabling browser saving on a submitted form without changing historical answers', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['properties' => [[
        'id' => 'name', 'name' => 'Name', 'type' => 'text', 'remember_on_device' => true,
    ]]]);
    $submission = $form->submissions()->create(['status' => 'completed', 'data' => ['name' => 'Historical answer']]);
    $data = (new FormResource($form))->toArray(request());
    $data['properties'][0]['remember_on_device'] = false;
    $data['expected_revision'] = $data['definition_revision'];
    $data['properties'][0]['hidden'] = true;

    $this->putJson(route('open.forms.update', $form), $data)
        ->assertSuccessful()
        ->assertJsonPath('form.properties.0.remember_on_device', false)
        ->assertJsonPath('form.properties.0.hidden', true);
    expect($submission->fresh()->data)->toBe(['name' => 'Historical answer'])
        ->and($form->fresh()->submissions()->count())->toBe(1);
});

it('retains normal plan cleanup when browser saving is explicitly disabled', function (string $flag) {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->makeForm($user, $workspace, ['properties' => [[
        'id' => 'name', 'name' => 'Name', 'type' => 'text', 'remember_on_device' => false, $flag => true,
    ]]]);
    $data = (new FormResource($form))->toArray(request());

    $this->postJson(route('open.forms.store'), $data)
        ->assertSuccessful()
        ->assertJsonPath('form.properties.0.remember_on_device', false)
        ->assertJsonPath("form.properties.0.{$flag}", false);
})->with(['secret_input', 'generates_uuid', 'generates_auto_increment_id']);

it('round trips browser-saving flags through create update and the public form resource', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $properties = [
        ['id' => 'name', 'name' => 'Name', 'type' => 'text', 'remember_on_device' => true],
        ['id' => 'email', 'name' => 'Email', 'type' => 'email', 'remember_on_device' => true],
        ['id' => 'phone', 'name' => 'Phone', 'type' => 'phone_number', 'remember_on_device' => true],
        ['id' => 'off', 'name' => 'Off', 'type' => 'text', 'remember_on_device' => false],
        ['id' => 'untouched', 'name' => 'Untouched', 'type' => 'text'],
    ];
    $draft = $this->makeForm($user, $workspace, ['properties' => $properties, 'visibility' => 'public']);
    $data = (new FormResource($draft))->toArray(request());

    $created = $this->postJson(route('open.forms.store'), $data)->assertSuccessful();
    $form = Form::findOrFail($created->json('form.id'));
    expect($form->properties)->toBe($properties);
    $this->actingAsGuest();
    $this->getJson(route('forms.show', $form->slug))
        ->assertSuccessful()
        ->assertJsonPath('properties', $properties)
        ->assertJsonMissingPath('properties.4.remember_on_device');

    $this->actingAsUser($user);
    $data = (new FormResource($form))->toArray(request());
    $data['properties'][0]['remember_on_device'] = false;
    $data['expected_revision'] = $data['definition_revision'];
    unset($data['properties'][1]['remember_on_device']);

    $this->putJson(route('open.forms.update', $form), $data)->assertSuccessful();
    expect($form->fresh()->properties)->toBe($data['properties']);
    $this->actingAsGuest();
    $this->getJson(route('forms.show', $form->slug))
        ->assertSuccessful()
        ->assertJsonPath('properties.0.remember_on_device', false)
        ->assertJsonMissingPath('properties.1.remember_on_device')
        ->assertJsonPath('properties.2.remember_on_device', true)
        ->assertJsonMissingPath('properties.4.remember_on_device');
});

it('rejects incompatible updates without changing the stored field', function (array $settings) {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['properties' => [[
        'id' => 'name', 'name' => 'Name', 'type' => 'text', 'remember_on_device' => true,
    ]]]);
    $original = $form->properties;
    $data = (new FormResource($form))->toArray(request());
    $data['properties'][0] = array_merge($data['properties'][0], $settings);
    $data['expected_revision'] = $data['definition_revision'];

    $this->putJson(route('open.forms.update', $form), $data)
        ->assertUnprocessable()
        ->assertJsonValidationErrors('properties.0.remember_on_device');
    expect($form->fresh()->properties)->toBe($original);
})->with([
    'type' => [['type' => 'number']],
    'hidden' => [['hidden' => true]],
    'disabled' => [['disabled' => true]],
    'secret' => [['secret_input' => true]],
    'uuid' => [['generates_uuid' => true]],
    'auto increment' => [['generates_auto_increment_id' => true]],
    'multiline' => [['multi_lines' => true]],
    'pdf only' => [['pdf_display_mode' => 'pdf_only']],
    'malformed' => [['remember_on_device' => 'true']],
]);

it('saves and publishes a remembered single choice and refuses turning it into a multi-choice', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $draft = $this->makeForm($user, $workspace, ['visibility' => 'public', 'properties' => [[
        'id' => 'reporter', 'name' => 'Reported by', 'type' => 'select', 'without_dropdown' => true,
        'select' => ['options' => [['id' => 'a', 'name' => 'Dana'], ['id' => 'b', 'name' => 'Yossi']]],
        'remember_on_device' => true,
    ]]]);

    $created = $this->postJson(route('open.forms.store'), (new FormResource($draft))->toArray(request()))
        ->assertSuccessful();
    $form = Form::findOrFail($created->json('form.id'));
    expect($form->properties[0]['remember_on_device'])->toBeTrue();
    $this->actingAsGuest();
    $this->getJson(route('forms.show', $form->slug))
        ->assertSuccessful()
        ->assertJsonPath('properties.0.type', 'select')
        ->assertJsonPath('properties.0.remember_on_device', true);

    $this->actingAsUser($user);
    $original = $form->fresh()->properties;
    $data = (new FormResource($form))->toArray(request());
    $data['properties'][0]['type'] = 'multi_select';
    $data['expected_revision'] = $data['definition_revision'];
    $this->putJson(route('open.forms.update', $form), $data)
        ->assertUnprocessable()
        ->assertJsonValidationErrors('properties.0.remember_on_device');
    expect($form->fresh()->properties)->toBe($original);
});
