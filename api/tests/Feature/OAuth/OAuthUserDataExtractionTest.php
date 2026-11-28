<?php

use App\Integrations\OAuth\Apple\AppleProvider;
use App\Integrations\OAuth\Drivers\OAuthAppleDriver;
use App\Integrations\OAuth\OAuthProviderService;
use App\Service\OAuth\OAuthContextService;
use App\Service\OAuth\OAuthUserDataService;
use Laravel\Socialite\Facades\Socialite;
use Laravel\Socialite\Two\FacebookProvider;
use Laravel\Socialite\Two\GoogleProvider;
use Laravel\Socialite\Two\User as SocialiteUser;
use Tests\Helpers\OAuthBrowser;

uses()->group('oauth');

/**
 * What we take from a provider's callback, and what we choose to believe.
 *
 * The verification claim used to be read here as Google's field name, in a
 * service shared by every provider — which silently answered "unverified" for
 * anyone who spells it differently or, like Facebook, does not publish it at
 * all. It is now the driver's answer; these cases hold that line.
 */

function fakeSocialiteUser(array $raw, array $mapped = [], array $approvedScopes = []): SocialiteUser
{
    $user = new SocialiteUser();

    $user->setRaw($raw)->map(array_merge([
        'id' => 'provider-1',
        'nickname' => null,
        'name' => 'Sample Person',
        'email' => 'sample@example.com',
        'avatar' => null,
    ], $mapped));

    $user->token = 'access-token';
    $user->refreshToken = 'refresh-token';
    $user->approvedScopes = $approvedScopes;

    return $user;
}

function stubSocialiteDriver(string $name, string $providerClass, SocialiteUser $user): void
{
    // Mocked against the concrete provider class, not a bare mock: the drivers
    // type-hint their `$provider` property (GoogleProvider, FacebookProvider),
    // so an anonymous double is rejected on assignment.
    $provider = Mockery::mock($providerClass);
    $provider->shouldReceive('stateless')->andReturnSelf();
    $provider->shouldReceive('redirectUrl')->andReturnSelf();
    $provider->shouldReceive('user')->andReturn($user);

    Socialite::shouldReceive('driver')->with($name)->andReturn($provider);
}

function stubGoogle(SocialiteUser $user): void
{
    stubSocialiteDriver('google', GoogleProvider::class, $user);
}

function stubFacebook(SocialiteUser $user): void
{
    stubSocialiteDriver('facebook', FacebookProvider::class, $user);
}

/**
 * Apple's driver also reads the state off the callback request, to bind the
 * nonce and to find the name AppleFormPostBridge kept for it.
 */
function stubApple(SocialiteUser $user, ?string $bridgedName = null): void
{
    $provider = Mockery::mock(AppleProvider::class);
    $provider->shouldReceive('stateless', 'setNonce', 'redirectUrl')->andReturnSelf();
    $provider->shouldReceive('user')->andReturn($user);
    Socialite::shouldReceive('driver')->with('apple')->andReturn($provider);

    $state = OAuthBrowser::state(array_filter([
        'provider' => 'apple',
        'intent' => 'auth',
        OAuthAppleDriver::CONTEXT_NAME_KEY => $bridgedName,
    ]));
    request()->merge(['state' => $state]);
}

describe('the verification claim', function () {
    it('believes Google when Google says the address is verified', function () {
        stubGoogle(fakeSocialiteUser(['email_verified' => true]));

        $data = app(OAuthUserDataService::class)->extractFromRedirect(OAuthProviderService::Google);

        expect($data['email_verified'])->toBeTrue();
    });

    it('does not invent a claim Google declined to make', function () {
        stubGoogle(fakeSocialiteUser(['name' => 'No Claim Here']));

        $data = app(OAuthUserDataService::class)->extractFromRedirect(OAuthProviderService::Google);

        expect($data['email_verified'])->toBeFalse();
    });

    /**
     * The case the old inline read got wrong. Facebook publishes no claim, so
     * reading Google's field name here rejected every Facebook sign-in for an
     * address that already had an account.
     */
    it('accepts a Facebook address even though Facebook publishes no claim', function () {
        config(['services.facebook.trust_email' => true]);
        stubFacebook(fakeSocialiteUser(['id' => 'fb-1', 'name' => 'FB Person']));

        $data = app(OAuthUserDataService::class)->extractFromRedirect(OAuthProviderService::Facebook);

        expect($data['email_verified'])->toBeTrue();
    });

    it('honours an operator who has opted out of trusting Facebook', function () {
        config(['services.facebook.trust_email' => false]);
        stubFacebook(fakeSocialiteUser(['id' => 'fb-1', 'name' => 'FB Person']));

        $data = app(OAuthUserDataService::class)->extractFromRedirect(OAuthProviderService::Facebook);

        expect($data['email_verified'])->toBeFalse();
    });
});

describe('Apple', function () {
    it('believes Apple when it says the address is verified, as a string or a boolean', function (mixed $claim) {
        stubApple(fakeSocialiteUser(['sub' => 'apple-1', 'email_verified' => $claim]));

        $data = app(OAuthUserDataService::class)->extractFromRedirect(OAuthProviderService::Apple);

        expect($data['email_verified'])->toBeTrue();
    })->with(['true', true]);

    it('does not believe an address Apple says it did not verify', function () {
        stubApple(fakeSocialiteUser(['sub' => 'apple-1', 'email_verified' => 'false']));

        $data = app(OAuthUserDataService::class)->extractFromRedirect(OAuthProviderService::Apple);

        expect($data['email_verified'])->toBeFalse();
    });

    it('takes the name the bridge kept for the state, never one from the callback request', function () {
        request()->merge(['user' => json_encode(['name' => ['firstName' => 'Posted', 'lastName' => 'Name']])]);
        stubApple(fakeSocialiteUser(['sub' => 'apple-1', 'email_verified' => 'true'], ['name' => 'Posted Name']), 'Dana Levi');

        $data = app(OAuthUserDataService::class)->extractFromRedirect(OAuthProviderService::Apple);

        expect($data['name'])->toBe('Dana Levi');
    });

    it('names the account after its address when Apple sends no name', function () {
        stubApple(fakeSocialiteUser(['sub' => 'apple-1', 'email_verified' => 'true'], ['name' => null]));

        $data = app(OAuthUserDataService::class)->extractFromRedirect(OAuthProviderService::Apple);

        expect($data['name'])->toBe('sample@example.com');
    });
});

describe('normalisation', function () {
    /**
     * Socialite derives approvedScopes from the token response's `scope` key.
     * Facebook's response has none, so Socialite hands back [''] — a granted
     * permission named "", which would be persisted and later read back as one.
     */
    it('drops the empty scope Socialite invents for Facebook', function () {
        config(['services.facebook.trust_email' => true]);
        stubFacebook(fakeSocialiteUser(
            ['id' => 'fb-1', 'name' => 'FB Person'],
            [],
            [''],
        ));

        $data = app(OAuthUserDataService::class)->extractFromRedirect(OAuthProviderService::Facebook);

        expect($data['scopes'])->toBe([]);
    });

    it('keeps the scopes a provider actually reported', function () {
        stubGoogle(fakeSocialiteUser(
            ['email_verified' => true],
            [],
            ['openid', 'email'],
        ));

        $data = app(OAuthUserDataService::class)->extractFromRedirect(OAuthProviderService::Google);

        expect($data['scopes'])->toBe(['openid', 'email']);
    });

    it('lowercases the address whatever casing the provider used', function () {
        stubGoogle(fakeSocialiteUser(
            ['email_verified' => true],
            ['email' => 'Mixed.Case@Example.COM'],
        ));

        $data = app(OAuthUserDataService::class)->extractFromRedirect(OAuthProviderService::Google);

        expect($data['email'])->toBe('mixed.case@example.com');
    });
});
