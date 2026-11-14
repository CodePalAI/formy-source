<?php

use App\Http\Resources\FormResource;
use App\Models\Forms\Form;

it('persists cover placement and logo settings when updating a form', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $payload = (new FormResource($form))->toArray(request());
    $payload['cover_settings'] = [
        'focal_point' => ['x' => 22, 'y' => 78],
        'brightness' => -25,
        'height' => 'tall',
        'zoom' => 160,
        'overlay' => 35,
    ];
    $payload['logo_settings'] = ['size' => 'large', 'align' => 'start'];

    $this->putJson(route('open.forms.update', $form), $payload, ['If-Match' => $payload['etag']])
        ->assertSuccessful();

    $fresh = $form->fresh();
    expect($fresh->cover_settings)->toBe($payload['cover_settings'])
        ->and($fresh->logo_settings)->toBe($payload['logo_settings']);
});

it('exposes the branding settings back through the form resource', function () {
    // The editor reads these straight off the resource, so a value that saves
    // but never comes back would silently reset on the next page load.
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $form->update([
        'cover_settings' => ['focal_point' => ['x' => 10, 'y' => 90], 'height' => 'short'],
        'logo_settings' => ['size' => 'small', 'align' => 'end'],
    ]);

    $this->getJson(route('open.forms.show', $form))
        ->assertSuccessful()
        ->assertJsonPath('cover_settings.focal_point.x', 10)
        ->assertJsonPath('cover_settings.height', 'short')
        ->assertJsonPath('logo_settings.size', 'small')
        ->assertJsonPath('logo_settings.align', 'end');
});

it('rejects a cover height outside the supported set', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $payload = (new FormResource($form))->toArray(request());
    $payload['cover_settings'] = ['height' => 'h-screen'];

    $this->putJson(route('open.forms.update', $form), $payload, ['If-Match' => $payload['etag']])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['cover_settings.height']);
});

it('rejects a zoom below 100%, which would letterbox the band', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $payload = (new FormResource($form))->toArray(request());
    $payload['cover_settings'] = ['zoom' => 40];

    $this->putJson(route('open.forms.update', $form), $payload, ['If-Match' => $payload['etag']])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['cover_settings.zoom']);
});

it('rejects an unsupported logo size or alignment', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $payload = (new FormResource($form))->toArray(request());
    $payload['logo_settings'] = ['size' => 'enormous', 'align' => 'justify'];

    $this->putJson(route('open.forms.update', $form), $payload, ['If-Match' => $payload['etag']])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['logo_settings.size', 'logo_settings.align']);
});

it('does not bake defaults into a form that never set branding options', function () {
    // Every form predating these controls has no settings, and a plain save
    // must not start writing a height or a logo size into them: the renderers
    // treat "absent" as "default", and a materialized default would freeze the
    // form against any future change to that default.
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $payload = (new FormResource($form))->toArray(request());

    $this->putJson(route('open.forms.update', $form), $payload, ['If-Match' => $payload['etag']])
        ->assertSuccessful();

    $fresh = Form::findOrFail($form->id);
    expect($fresh->cover_settings ?? [])->toBe([])
        ->and($fresh->logo_settings ?? [])->toBe([]);
});
