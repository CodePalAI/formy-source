<?php

use App\Http\Resources\FormResource;
use App\Models\Forms\Form;

it('returns configuration maps with stable JSON types to owners and respondents', function (string $state, bool $ownerView) {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    $settings = match ($state) {
        'null' => null,
        'empty' => [],
        'configured' => ['navigation_arrows' => false],
    };
    $translations = match ($state) {
        'null' => null,
        'empty' => [],
        'configured' => ['focused_next_button_text' => 'Continue'],
    };
    $form = $this->createForm($user, $workspace, [
        'visibility' => 'public',
        'settings' => $settings,
        'translations' => $translations,
    ]);

    if ($ownerView) {
        $this->actingAsUser($user);
    }

    $response = $this->getJson(route($ownerView ? 'open.forms.show' : 'forms.show', $form->slug))
        ->assertSuccessful();
    $body = json_decode($response->getContent(), false, 512, JSON_THROW_ON_ERROR);

    expect($body->settings)->toBeInstanceOf(stdClass::class)
        ->and((array) $body->settings)->toBe($settings ?? [])
        ->and($body->translations)->toBeInstanceOf(stdClass::class)
        ->and((array) $body->translations)->toBe($translations ?? [])
        ->and($body->properties)->toBeArray()
        ->and($body->signing_flow_steps)->toBe([]);
})->with(['null', 'empty', 'configured'])->with([
    'owner' => true,
    'respondent' => false,
]);

it('keeps empty configuration maps as objects after a native-shaped form write', function (string $method) {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $attributes = [
        'visibility' => 'draft',
        'properties' => [],
        'settings' => [],
        'translations' => [],
    ];
    $form = $method === 'POST'
        ? $this->makeForm($user, $workspace, $attributes)
        : $this->createForm($user, $workspace, $attributes);
    $data = (new FormResource($form))->toArray(request());
    $data['settings'] = new stdClass();
    $data['translations'] = new stdClass();

    $response = $this->json($method, $method === 'POST'
        ? route('open.forms.store')
        : route('open.forms.update', $form), $data, $method === 'PUT' ? ['If-Match' => $data['etag']] : [])
        ->assertSuccessful();
    $body = json_decode($response->getContent(), false, 512, JSON_THROW_ON_ERROR);
    $stored = Form::findOrFail($body->form->id);
    $readback = $this->getJson(route('open.forms.show', $stored->slug))->assertSuccessful();
    $readbackBody = json_decode($readback->getContent(), false, 512, JSON_THROW_ON_ERROR);

    foreach (['settings', 'translations'] as $key) {
        expect($stored->{$key})->toBe([])
            ->and($body->form->{$key})->toBeInstanceOf(stdClass::class)
            ->and((array) $body->form->{$key})->toBe([])
            ->and($readbackBody->{$key})->toBeInstanceOf(stdClass::class)
            ->and((array) $readbackBody->{$key})->toBe([]);
    }
})->with(['POST', 'PUT']);
