<?php

use App\Enums\AccessTokenAbility;
use App\Models\User;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Password;
use Tests\Helpers\McpOAuth;

/**
 * A new password, set from the settings page or through a reset link, ends
 * every JWT issued before it (tokens_valid_after, read by RevocableJwtGuard).
 * Whoever knew the old password loses the sessions it opened. The session that
 * changed the password is handed a fresh token and stays signed in.
 */

/** One request, read from its own credential, as each is in production. */
function sessionRequest(?string $jwt, string $method, string $path, array $body = [])
{
    McpOAuth::resetAuth();
    $request = $jwt === null ? test()->withoutToken() : test()->withToken($jwt);

    return $request->json($method, $path, $body);
}

function sessionLogin(string $email, string $password = 'Abcd@1234', bool $remember = false): array
{
    return sessionRequest(null, 'POST', '/login', ['email' => $email, 'password' => $password, 'remember' => $remember])
        ->assertOk()->json();
}

it('ends every earlier session on a password change, and keeps the one that made it', function () {
    $user = User::factory()->create();
    $elsewhere = sessionLogin($user->email)['token'];
    $here = sessionLogin($user->email, remember: true);

    $this->travel(5)->seconds();
    $response = sessionRequest($here['token'], 'PATCH', '/settings/password', [
        'current_password' => 'Abcd@1234',
        'password' => 'Abcd@1234_updated',
        'password_confirmation' => 'Abcd@1234_updated',
    ])->assertOk()->assertJsonStructure(['token', 'token_type', 'expires_in']);

    expect(Hash::check('Abcd@1234_updated', $user->fresh()->password))->toBeTrue()
        ->and($user->fresh()->tokens_valid_after)->not->toBeNull()
        // The remember-me intent carries over to the new token.
        ->and($response->json('expires_in'))->toBeGreaterThan(config('jwt.remember_ttl') * 60 - 60);

    sessionRequest($elsewhere, 'GET', '/user')->assertUnauthorized();
    sessionRequest($here['token'], 'GET', '/user')->assertUnauthorized();
    sessionRequest($elsewhere, 'POST', '/auth/refresh')->assertUnauthorized();

    sessionRequest($response->json('token'), 'GET', '/user')->assertOk()->assertJsonPath('email', $user->email);
    sessionLogin($user->email, 'Abcd@1234_updated');
});

it('leaves a refused password change without effect on any session', function () {
    $user = User::factory()->create();
    $jwt = sessionLogin($user->email)['token'];

    $this->travel(5)->seconds();
    sessionRequest($jwt, 'PATCH', '/settings/password', [
        'current_password' => 'wrong-password',
        'password' => 'Abcd@1234_updated',
        'password_confirmation' => 'Abcd@1234_updated',
    ])->assertUnprocessable();

    expect($user->fresh()->tokens_valid_after)->toBeNull();
    sessionRequest($jwt, 'GET', '/user')->assertOk();
});

it('ends every earlier session on a password reset', function () {
    $user = User::factory()->create();
    $jwt = sessionLogin($user->email)['token'];
    $pat = $user->createToken('integration', [AccessTokenAbility::WorkspacesRead->value])->plainTextToken;

    $this->travel(5)->seconds();
    sessionRequest(null, 'POST', '/password/reset', [
        'token' => Password::createToken($user),
        'email' => $user->email,
        'password' => 'Abcd@1234_reset',
        'password_confirmation' => 'Abcd@1234_reset',
    ])->assertSuccessful()->assertJsonMissingPath('token');

    expect($user->fresh()->tokens_valid_after)->not->toBeNull();
    sessionRequest($jwt, 'GET', '/user')->assertUnauthorized();
    sessionRequest($jwt, 'POST', '/auth/refresh')->assertUnauthorized();

    // Personal access tokens are integrations the owner made on purpose.
    expect($user->tokens()->count())->toBe(1);
    sessionRequest($pat, 'GET', '/open/workspaces')->assertOk();

    sessionRequest(sessionLogin($user->email, 'Abcd@1234_reset')['token'], 'GET', '/user')->assertOk();
});
