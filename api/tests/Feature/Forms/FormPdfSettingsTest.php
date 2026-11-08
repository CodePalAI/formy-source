<?php

use App\Http\Resources\FormResource;
use App\Models\Forms\Form;

it('persists supported PDF settings when creating a form', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->makeForm($user, $workspace);
    $payload = (new FormResource($form))->toArray(request());
    $payload['pdf_settings'] = [
        'enabled' => true,
        'attach_to_owner_email' => true,
        'attach_to_respondent_email' => true,
        'show_on_thank_you' => true,
        'include_signature_certificate' => true,
        'include_in_webhooks' => 'url+base64',
    ];

    $response = $this->postJson(route('open.forms.store'), $payload)
        ->assertSuccessful();

    $createdForm = Form::findOrFail($response->json('form.id'));
    expect($createdForm->pdf_settings)->toEqual($payload['pdf_settings']);
});

it('persists supported PDF settings when updating a form', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $payload = (new FormResource($form))->toArray(request());
    $payload['pdf_settings'] = [
        'enabled' => true,
        'attach_to_owner_email' => false,
        'attach_to_respondent_email' => true,
        'show_on_thank_you' => false,
        'include_signature_certificate' => false,
        'include_in_webhooks' => 'url',
    ];

    $this->putJson(route('open.forms.update', $form), $payload, ['If-Match' => $payload['etag']])
        ->assertSuccessful();

    expect($form->fresh()->pdf_settings)->toBe($payload['pdf_settings']);
});

it('rejects unknown PDF setting keys', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $payload = (new FormResource($form))->toArray(request());
    $payload['pdf_settings'] = [
        'enabled' => true,
        'unexpected_delivery_channel' => true,
    ];

    $this->putJson(route('open.forms.update', $form), $payload, ['If-Match' => $payload['etag']])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['pdf_settings']);
});

it('persists the opt-in brand accent flag', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $payload = (new FormResource($form))->toArray(request());
    $payload['pdf_settings'] = ['accent_from_brand' => true];

    $this->putJson(route('open.forms.update', $form), $payload, ['If-Match' => $payload['etag']])
        ->assertSuccessful();

    expect($form->fresh()->pdf_settings)->toBe(['accent_from_brand' => true]);
});

it('persists the brand accent flag alongside the other PDF settings', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $payload = (new FormResource($form))->toArray(request());
    $payload['pdf_settings'] = [
        'enabled' => true,
        'attach_to_owner_email' => true,
        'accent_from_brand' => true,
    ];

    $this->putJson(route('open.forms.update', $form), $payload, ['If-Match' => $payload['etag']])
        ->assertSuccessful();

    expect($form->fresh()->pdf_settings)->toBe($payload['pdf_settings']);
});

it('lets a form turn the brand accent back off', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $form->pdf_settings = ['accent_from_brand' => true];
    $form->save();

    $payload = (new FormResource($form->fresh()))->toArray(request());
    $payload['pdf_settings'] = ['accent_from_brand' => false];

    $this->putJson(route('open.forms.update', $form), $payload, ['If-Match' => $payload['etag']])
        ->assertSuccessful();

    expect($form->fresh()->pdf_settings)->toBe(['accent_from_brand' => false]);
});

it('rejects a non-boolean brand accent flag', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $payload = (new FormResource($form))->toArray(request());
    $payload['pdf_settings'] = ['accent_from_brand' => 'sometimes'];

    $this->putJson(route('open.forms.update', $form), $payload, ['If-Match' => $payload['etag']])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['pdf_settings.accent_from_brand']);
});

it('exposes the brand accent flag and the form colour to the client', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $form->pdf_settings = ['accent_from_brand' => true];
    $form->color = '#FF0000';
    $form->save();

    $payload = (new FormResource($form->fresh()))->toArray(request());

    expect($payload['pdf_settings'])->toBe(['accent_from_brand' => true])
        ->and($payload['color'])->toBe('#FF0000');
});
