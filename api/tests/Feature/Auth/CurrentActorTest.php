<?php

use App\Http\Resources\FormResource;
use App\Models\User;

it('resolves current user on mvp route in local actor mode', function () {
    $user = User::factory()->create([
        'email' => 'local@formy.test',
    ]);

    $this->createUserWorkspace($user);

    config([
        'formy.actor_provider' => 'local',
        'formy.local_actor.email' => 'local@formy.test',
    ]);

    $this->getJson(route('user.current'))
        ->assertSuccessful()
        ->assertJsonPath('email', 'local@formy.test');
});

it('creates forms on mvp routes without jwt in local actor mode', function () {
    $user = User::factory()->create([
        'email' => 'local@formy.test',
    ]);

    $workspace = $this->createUserWorkspace($user);

    config([
        'formy.actor_provider' => 'local',
        'formy.local_actor.email' => 'local@formy.test',
    ]);

    $form = $this->makeForm($user, $workspace);
    $payload = (new FormResource($form))->toArray(request());

    $response = $this->postJson(route('open.forms.store'), $payload)
        ->assertSuccessful();

    $this->assertDatabaseHas('forms', [
        'id' => $response->json('form.id'),
        'creator_id' => $user->id,
        'workspace_id' => $workspace->id,
    ]);
});

it('preserves same-workspace role denials as 403 in local actor mode', function () {
    $owner = User::factory()->create();
    $workspace = $this->createUserWorkspace($owner);
    $form = $this->createForm($owner, $workspace);

    $readonly = User::factory()->create([
        'email' => 'local-readonly@formy.test',
    ]);
    $workspace->users()->attach($readonly, ['role' => 'readonly']);

    config([
        'formy.actor_provider' => 'local',
        'formy.local_actor.email' => 'local-readonly@formy.test',
    ]);

    $this->putJson(
        route('open.forms.update', $form),
        (new FormResource($form))->toArray(request())
    )->assertForbidden();
});

it('keeps non-mvp routes protected in local actor mode', function () {
    $user = User::factory()->create([
        'email' => 'local@formy.test',
    ]);
    $this->createUserWorkspace($user);

    config([
        'formy.actor_provider' => 'local',
        'formy.local_actor.email' => 'local@formy.test',
    ]);

    $this->getJson('/subscription/users-count')
        ->assertUnauthorized();

    // /templates GET is publicly accessible in the full route surface
    // (no auth middleware), so it returns 200 here. The "non-mvp routes
    // protected" guarantee covered by this test is specifically about
    // auth-gated routes — local actor mode must NOT silently grant access
    // to routes that lack `resolve.actor` middleware.
});

it('returns 503 when local actor user cannot be resolved', function () {
    config([
        'formy.actor_provider' => 'local',
        'formy.local_actor.email' => 'missing@formy.test',
    ]);

    $this->getJson(route('user.current'))
        ->assertStatus(503)
        ->assertJsonPath('message', 'The local workspace is not ready yet.');
});

it('returns 503 when local actor has no workspace context', function () {
    User::factory()->create([
        'email' => 'local@formy.test',
    ]);

    config([
        'formy.actor_provider' => 'local',
        'formy.local_actor.email' => 'local@formy.test',
    ]);

    $this->getJson(route('user.current'))
        ->assertStatus(503)
        ->assertJsonPath('message', 'The local workspace is not ready yet.');
});
