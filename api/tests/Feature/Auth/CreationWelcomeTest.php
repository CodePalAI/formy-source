<?php

use App\Models\User;

/**
 * The once-per-account greeting at the top of the create-form wizard.
 *
 * It lives on the user rather than in localStorage for the same reason the
 * guided tours do — a greeting that replays on a second device is not a
 * greeting — but with one extra requirement the tours do not have: the client
 * needs to know whether *this* request is the one that claimed it, so that two
 * tabs open on the wizard cannot both fire confetti.
 */

it('exposes a null welcome timestamp to a brand new user', function () {
    $user = $this->actingAsUser();

    $this->getJson(route('user.current'))
        ->assertSuccessful()
        ->assertJsonPath('creation_welcome_seen_at', null);

    expect($user->fresh()->creation_welcome_seen_at)->toBeNull();
});

it('claims the welcome for the current user', function () {
    $user = $this->actingAsUser();

    $this->postJson(route('user.creation-welcome'))
        ->assertSuccessful()
        ->assertJsonPath('welcomed', true)
        ->assertJsonPath('user.id', $user->id)
        ->assertJsonPath('user.creation_welcome_seen_at', fn ($value) => $value !== null);

    expect($user->fresh()->creation_welcome_seen_at)->not->toBeNull();
});

it('tells a second request that the welcome was already claimed', function () {
    // The whole point of the endpoint. Two tabs on the wizard both ask; only
    // the one that actually won the write is allowed to celebrate.
    $user = $this->actingAsUser();

    $this->postJson(route('user.creation-welcome'))
        ->assertSuccessful()
        ->assertJsonPath('welcomed', true);

    $this->postJson(route('user.creation-welcome'))
        ->assertSuccessful()
        ->assertJsonPath('welcomed', false);
});

it('keeps the original welcome timestamp when the wizard is revisited', function () {
    $user = $this->actingAsUser();
    $seenAt = now()->subDays(3);
    $user->forceFill(['creation_welcome_seen_at' => $seenAt])->save();

    $this->postJson(route('user.creation-welcome'))
        ->assertSuccessful()
        ->assertJsonPath('welcomed', false);

    expect($user->fresh()->creation_welcome_seen_at->timestamp)->toBe($seenAt->timestamp);
});

it('rejects the welcome acknowledgement for a guest', function () {
    $this->postJson(route('user.creation-welcome'))->assertUnauthorized();
});

it('never leaks another user welcome state', function () {
    $other = User::factory()->create(['creation_welcome_seen_at' => now()]);
    $this->actingAsUser();

    // Hidden on the model, so it can only ever surface through UserResource's
    // owner-only personal-data block.
    $payload = (new App\Http\Resources\UserResource($other))->toArray(request());

    expect($payload)->not->toHaveKey('creation_welcome_seen_at');
});

it('does not let the welcome state be set through profile data', function () {
    // It is onboarding state, not a profile field: if it were mass assignable
    // anyone could skip — or replay — their own greeting.
    $user = $this->actingAsUser();

    $user->fill(['creation_welcome_seen_at' => now()]);

    expect($user->creation_welcome_seen_at)->toBeNull();
});

/**
 * `has_forms` decides where signing in lands, so it has to be true the moment
 * a form exists — not ten minutes later.
 */
it('reports fresh form presence within the same request cycle', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $this->getJson(route('user.current'))
        ->assertSuccessful()
        ->assertJsonPath('has_forms', false);

    $this->createForm($user, $workspace);

    $this->getJson(route('user.current'))
        ->assertSuccessful()
        ->assertJsonPath('has_forms', true);
});

it('never spends the greeting on an impersonated session', function () {
    $user = \App\Models\User::factory()->create();
    $token = auth('api')->claims(['admin_impersonating' => true, 'impersonator_id' => 999])->login($user);

    $this->withToken($token)
        ->postJson(route('user.creation-welcome'))
        ->assertSuccessful()
        ->assertJsonPath('welcomed', false);

    expect($user->fresh()->creation_welcome_seen_at)->toBeNull();
});
