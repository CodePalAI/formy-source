<?php

use App\Models\User;

/**
 * A personal access token survives a password reset, so an open session must
 * not be enough to mint one: whoever holds it would keep API access after the
 * owner reset the password to throw them out.
 */
function createPat(array $body)
{
    return test()->postJson(route('settings.tokens.store'), array_merge([
        'name' => 'Zapier',
        'abilities' => ['forms-read'],
    ], $body));
}

it('refuses to create a token without the current password', function () {
    $user = $this->actingAsUser();

    createPat([])->assertStatus(422)->assertJsonValidationErrors('current_password');
    createPat(['current_password' => 'not-the-password'])->assertStatus(422)->assertJsonValidationErrors('current_password');

    expect($user->tokens()->count())->toBe(0);
});

it('creates the token with the current password', function () {
    $user = $this->actingAsUser();

    createPat(['current_password' => 'Abcd@1234'])->assertSuccessful()->assertJsonStructure(['token']);

    expect($user->tokens()->count())->toBe(1);
});

it('stops guessing the password after five wrong tries', function () {
    $user = $this->actingAsUser();

    foreach (range(1, 5) as $ignored) {
        createPat(['current_password' => 'guess'])->assertStatus(422);
    }

    createPat(['current_password' => 'Abcd@1234'])->assertStatus(429);
    expect($user->tokens()->count())->toBe(0);
});

it('does not ask an account that has no password for one', function () {
    $user = User::factory()->create(['password' => null]);
    $this->actingAs($user, 'api');

    createPat([])->assertSuccessful();
    expect($user->tokens()->count())->toBe(1);
});
