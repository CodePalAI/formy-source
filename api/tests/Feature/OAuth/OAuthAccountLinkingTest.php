<?php

use App\Integrations\OAuth\OAuthProviderService;
use App\Models\User;
use App\Service\OAuth\OAuthUserService;
use Illuminate\Http\Exceptions\HttpResponseException;

uses()->group('oauth');

/**
 * Upstream refused, with a 409, to sign anyone in through OAuth when a password
 * account already held the address. That blocks account takeover — but it also
 * permanently locks out every user who registered with a password and then
 * clicks the "sign in with Google" button we put on the login page, with no way
 * out from the UI. This is one of the two ways a real account becomes stuck.
 *
 * The takeover risk is a provider that lets someone claim an address they do
 * not control. So we link when the provider itself asserts the address is
 * verified, and keep refusing when it does not.
 */

function oauthUserData(string $email, ?bool $verified): array
{
    $data = [
        'name' => 'Existing Person',
        'email' => $email,
        'provider_user_id' => 'google-1234',
    ];

    if ($verified !== null) {
        $data['email_verified'] = $verified;
    }

    return $data;
}

function linkAttempt(array $userData): User
{
    return app(OAuthUserService::class)
        ->findOrCreateUser($userData, OAuthProviderService::Google);
}

it('links a password account when the provider vouches for the address', function () {
    $user = User::factory()->create([
        'email' => 'linked@example.com',
        'email_verified_at' => now(),
    ]);

    expect(linkAttempt(oauthUserData('linked@example.com', true))->id)->toBe($user->id);
});

it('matches the account even when the provider returns a differently cased address', function () {
    $user = User::factory()->create(['email' => 'casing@example.com']);

    expect(linkAttempt(oauthUserData('Casing@Example.com', true))->id)->toBe($user->id);
});

it('verifies an unverified account that arrives through a verified provider', function () {
    $user = User::factory()->create([
        'email' => 'unverified@example.com',
        'email_verified_at' => null,
    ]);

    linkAttempt(oauthUserData('unverified@example.com', true));

    expect($user->fresh()->email_verified_at)->not->toBeNull();
});

it('still refuses when the provider says the address is unverified', function () {
    User::factory()->create(['email' => 'unvouched@example.com']);

    expect(fn () => linkAttempt(oauthUserData('unvouched@example.com', false)))
        ->toThrow(HttpResponseException::class);
});

it('still refuses when the provider says nothing about the address', function () {
    User::factory()->create(['email' => 'silent@example.com']);

    expect(fn () => linkAttempt(oauthUserData('silent@example.com', null)))
        ->toThrow(HttpResponseException::class);
});

it('does not treat a truthy string as a verification claim', function () {
    User::factory()->create(['email' => 'stringy@example.com']);

    $data = oauthUserData('stringy@example.com', null);
    $data['email_verified'] = 'true';

    expect(fn () => linkAttempt($data))->toThrow(HttpResponseException::class);
});
