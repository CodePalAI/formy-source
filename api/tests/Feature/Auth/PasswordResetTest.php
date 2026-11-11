<?php

use App\Models\User;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Password;

/**
 * The reset endpoint used to fall back to Laravel's `Password::defaults()`,
 * which checks length and nothing else. That made the password policy depend on
 * which door the user walked through: a value rejected at sign-up could be set
 * via a reset link. These cover both directions of that alignment.
 */
it('accepts a reset to a long password with no special character', function () {
    $user = User::factory()->create();

    $this->postJson('/password/reset', [
        'token' => Password::createToken($user),
        'email' => $user->email,
        'password' => 'longbutsimplepassword1',
        'password_confirmation' => 'longbutsimplepassword1',
    ])->assertSuccessful();

    expect(Hash::check('longbutsimplepassword1', $user->fresh()->password))->toBeTrue();
});

it('rejects a reset to a password with no digit, matching the sign-up policy', function () {
    $user = User::factory()->create();

    $response = $this->postJson('/password/reset', [
        'token' => Password::createToken($user),
        'email' => $user->email,
        'password' => 'onlylettershere',
        'password_confirmation' => 'onlylettershere',
    ])->assertStatus(422)
        ->assertJsonValidationErrors(['password']);

    expect($response->json('errors.password.0'))->toBe(trans('validation.custom.password.regex'));
    expect(Hash::check('onlylettershere', $user->fresh()->password))->toBeFalse();
});

it('rejects a reset to a password shorter than the minimum', function () {
    $user = User::factory()->create();

    $this->postJson('/password/reset', [
        'token' => Password::createToken($user),
        'email' => $user->email,
        'password' => 'Ab1cd',
        'password_confirmation' => 'Ab1cd',
    ])->assertStatus(422)
        ->assertJsonValidationErrors(['password']);
});
