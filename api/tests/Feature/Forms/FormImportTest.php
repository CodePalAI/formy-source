<?php

it('imports a typeform export into a draft form', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);

    $payload = [
        'title' => 'Imported survey',
        'fields' => [
            ['type' => 'short_text', 'title' => 'Your name', 'validations' => ['required' => true]],
            ['type' => 'email', 'title' => 'Email'],
            ['type' => 'multiple_choice', 'title' => 'Plan', 'properties' => ['choices' => [['label' => 'A'], ['label' => 'B']]]],
        ],
    ];

    $res = $this->postJson(route('open.forms.import'), [
        'workspace_id' => $workspace->id,
        'provider' => 'typeform',
        'payload' => $payload,
    ])->assertSuccessful()->json();

    expect($res['form']['title'])->toBe('Imported survey')
        ->and($res['form']['visibility'])->toBe('draft')
        ->and(collect($res['form']['properties'])->pluck('type')->all())->toBe(['text', 'email', 'select']);
});

it('rejects an unsupported provider', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);

    $this->postJson(route('open.forms.import'), [
        'workspace_id' => $workspace->id,
        'provider' => 'nope',
        'payload' => ['x' => 1],
    ])->assertStatus(422);
});

it('does not opt imported fields into browser saving from provider payload flags', function (string $provider, array $payload) {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);

    $response = $this->postJson(route('open.forms.import'), [
        'workspace_id' => $workspace->id,
        'provider' => $provider,
        'payload' => $payload,
    ])->assertSuccessful();

    $form = \App\Models\Forms\Form::findOrFail($response->json('form.id'));
    expect($form->properties)->toHaveCount(1)
        ->and($form->properties[0])->not->toHaveKey('remember_on_device');
    $response->assertJsonMissingPath('form.properties.0.remember_on_device');
})->with([
    'typeform' => ['typeform', ['title' => 'Imported', 'fields' => [[
        'type' => 'short_text', 'title' => 'Name', 'remember_on_device' => true,
    ]]]],
    'tally' => ['tally', ['title' => 'Imported', 'blocks' => [[
        'type' => 'INPUT_TEXT', 'title' => 'Name', 'remember_on_device' => true,
    ]]]],
    'google forms' => ['google_forms', ['title' => 'Imported', 'items' => [[
        'title' => 'Name', 'remember_on_device' => true,
        'questionItem' => ['question' => ['textQuestion' => [], 'remember_on_device' => true]],
    ]]]],
    'fillout' => ['fillout', ['title' => 'Imported', 'questions' => [[
        'type' => 'ShortAnswer', 'title' => 'Name', 'remember_on_device' => true,
    ]]]],
]);
