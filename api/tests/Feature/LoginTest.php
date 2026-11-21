<?php

use App\Models\User;
use Tymon\JWTAuth\Facades\JWTAuth;

it('can login to Forms', function () {
    $user = User::factory()->create();

    $this->postJson('/login', [
        'email' => $user->email,
        'password' => 'Abcd@1234',
    ])
        ->assertSuccessful()
        ->assertJsonStructure(['token', 'expires_in'])
        ->assertJson(['token_type' => 'bearer']);
});

it('returns the actual extended expiry for remembered logins', function () {
    config([
        'jwt.ttl' => 60,
        'jwt.remember_ttl' => 60 * 24 * 30,
    ]);

    $user = User::factory()->create();

    $response = $this->postJson('/login', [
        'email' => $user->email,
        'password' => 'Abcd@1234',
        'remember' => true,
    ])->assertSuccessful();

    $payload = JWTAuth::setToken($response->json('token'))->getPayload();
    $actualLifetime = $payload->get('exp') - time();

    $this->assertEqualsWithDelta($actualLifetime, $response->json('expires_in'), 1);
    $this->assertEqualsWithDelta(config('jwt.remember_ttl') * 60, $response->json('expires_in'), 1);
});

it('can fetch current user', function () {
    $this->actingAs(User::factory()->create())
        ->getJson('/user')
        ->assertSuccessful()
        ->assertJsonStructure(['id', 'name', 'email']);
});

it('can log out', function () {
    $this->postJson('/login', [
        'email' => User::factory()->create()->email,
        'password' => 'Abcd@1234',
    ])->assertSuccessful();

    $this->assertAuthenticated();
    $this->postJson('/logout')
        ->assertSuccessful();

    $this->assertGuest();
    $this->getJson('/user')
        ->assertStatus(401);
});

it('cannot login if user is blocked', function () {
    $user = User::factory()->create([
        'blocked_at' => now(),
    ]);

    $this->postJson('/login', [
        'email' => $user->email,
        'password' => 'Abcd@1234',
    ])
        ->assertStatus(403)
        ->assertJson(['message' => 'החשבון שלכם נחסם. נא ליצור קשר עם התמיכה.']);

    $this->assertGuest();
});

it('keeps password login available when legacy OIDC force_login config is set', function () {
    config(['oidc.force_login' => true]);

    $user = User::factory()->create();

    $this->postJson('/login', [
        'email' => $user->email,
        'password' => 'Abcd@1234',
    ])
        ->assertSuccessful();

    config(['oidc.force_login' => false]);
});

/**
 * The sign-in form offers "reset your password" only when that is genuinely
 * the fix, and it decides from this code rather than by matching a translated
 * sentence. A blocked or unverified account must not carry it (they are
 * answered elsewhere with their own status), so the contract is worth pinning.
 */
it('marks a rejected password with a code the form can act on', function () {
    $user = User::factory()->create();

    $this->postJson('/login', [
        'email' => $user->email,
        'password' => 'not-the-right-password',
    ])
        ->assertStatus(422)
        ->assertJsonPath('error_code', 'invalid_credentials')
        ->assertJsonPath('message', trans('auth.failed'))
        ->assertJsonPath('errors.email.0', trans('auth.failed'));
});

/**
 * Same code, same sentence, for an address nobody ever registered — the form
 * must not become a way to find out which addresses have accounts.
 */
it('answers an unknown address exactly as it answers a wrong password', function () {
    $this->postJson('/login', [
        'email' => 'nobody@example.com',
        'password' => 'not-the-right-password',
    ])
        ->assertStatus(422)
        ->assertJsonPath('error_code', 'invalid_credentials')
        ->assertJsonPath('message', trans('auth.failed'));
});

it('does not offer a password reset to a blocked account', function () {
    $user = User::factory()->create(['blocked_at' => now()]);

    $this->postJson('/login', [
        'email' => $user->email,
        'password' => 'Abcd@1234',
    ])
        ->assertStatus(403)
        ->assertJsonMissingPath('error_code');
});

/**
 * A sign-in attempt from someone who already holds a token is not an error the
 * user can act on — it is the sign-in form reporting that its own redirect
 * never landed. It reached production as a Hebrew "כבר התחברתם" on a screen the
 * user had already finished with, right after a *successful* sign-in that left
 * her on /login. The client now recovers by navigating instead of rendering
 * that, which it decides from this code rather than by matching the sentence.
 */
it('marks an already-authenticated sign-in with a code the form can act on', function () {
    $this->actingAs(User::factory()->create())
        ->postJson('/login', [
            'email' => 'someone@example.com',
            'password' => 'Abcd@1234',
        ])
        ->assertStatus(400)
        ->assertJsonPath('error_code', 'already_authenticated')
        ->assertJsonPath('error', trans('messages.auth.already_authenticated'));
});
