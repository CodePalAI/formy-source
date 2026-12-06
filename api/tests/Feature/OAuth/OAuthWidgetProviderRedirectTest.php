<?php

use App\Integrations\OAuth\OAuthProviderService;
use App\Models\User;
use App\Service\OAuth\OAuthContextService;
use App\Service\OAuth\OAuthUserDataService;
use Tests\TestHelpers\MockOAuthProviders;

/*
 * FORMY-PHP-5R. POST /oauth/connect/google_one_tap reached the One Tap driver,
 * whose getRedirectUrl() throws because a widget provider has no authorization
 * URL, and the request ended as a 500. Widget providers (Google One Tap,
 * Telegram) sign in through /oauth/widget-callback only, so the redirect and
 * callback routes now refuse them as a client error before any state, context
 * or browser-binding cookie is issued.
 */

it('derives the redirect capability from the driver', function () {
    expect(OAuthProviderService::GoogleOneTap->usesRedirectFlow())->toBeFalse()
        ->and(OAuthProviderService::Telegram->usesRedirectFlow())->toBeFalse()
        ->and(OAuthProviderService::Google->usesRedirectFlow())->toBeTrue()
        ->and(OAuthProviderService::Facebook->usesRedirectFlow())->toBeTrue()
        ->and(OAuthProviderService::Apple->usesRedirectFlow())->toBeTrue()
        ->and(OAuthProviderService::Stripe->usesRedirectFlow())->toBeTrue();
});

it('refuses a widget provider on the connect route without issuing a state', function (string $provider, string $intent, bool $signedIn) {
    $this->mock(OAuthContextService::class)->shouldReceive('storeContext')->never();
    if ($signedIn) {
        $this->actingAs(User::factory()->create());
    }

    $response = $this->postJson("/oauth/connect/{$provider}", ['intent' => $intent]);

    $response->assertStatus(400)
        ->assertJsonPath('message', __('messages.oauth.no_redirect_auth'))
        ->assertJsonMissingPath('url')
        ->assertJsonMissingPath('state');
    expect(collect($response->headers->getCookies())->map->getName()->filter(
        fn ($name) => str_starts_with($name, 'formy_oauth_')
    ))->toBeEmpty();
})->with([
    'the exact request from the event' => ['google_one_tap', 'auth', false],
    'Telegram connection' => ['telegram', 'integration', true],
]);

it('refuses a widget provider on the callback route before reading the state', function (string $provider) {
    $this->mock(OAuthContextService::class)->shouldReceive('getContext')->never();
    $this->mock(OAuthUserDataService::class)->shouldReceive('extractFromRedirect')->never();

    $this->postJson("/oauth/{$provider}/callback", ['code' => 'synthetic-code', 'state' => 'synthetic-state'])
        ->assertStatus(400)
        ->assertJsonPath('error', __('messages.oauth.no_redirect_auth'));
})->with(['google_one_tap', 'telegram']);

it('still starts the redirect flow for Google', function () {
    MockOAuthProviders::mockGoogleProvider();

    $this->postJson('/oauth/connect/google', ['intent' => 'auth'])
        ->assertOk()
        ->assertJsonStructure(['url', 'state']);
});
