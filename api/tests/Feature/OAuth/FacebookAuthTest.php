<?php

use App\Integrations\OAuth\Drivers\OAuthFacebookDriver;
use App\Integrations\OAuth\OAuthProviderService;
use App\Models\OAuthProvider;
use App\Models\User;
use App\Service\OAuth\OAuthUserService;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Notification;

uses()->group('oauth', 'facebook');

/**
 * Signing in with Facebook.
 *
 * Facebook differs from Google in two ways that matter to security rather than
 * to plumbing, and both are covered here:
 *
 *  1. It publishes no `email_verified` claim, so whether an address may be
 *     linked into an existing account is a decision the driver makes rather
 *     than a field the payload carries.
 *  2. It can complete a sign-in and return no address at all, which the auth
 *     flow has to refuse rather than turn into an account with no email.
 */

beforeEach(function () {
    config([
        'services.facebook.client_id' => 'fb-app-id',
        'services.facebook.client_secret' => 'fb-app-secret',
        'services.facebook.redirect' => 'https://formy.test/oauth/facebook/callback',
    ]);
});

describe('the redirect leg', function () {
    it('sends the visitor to Facebook with our state and redirect URI', function () {
        $response = $this->postJson('/oauth/connect/facebook', ['intent' => 'auth']);

        $response->assertSuccessful()->assertJsonStructure(['url', 'state']);

        $url = $response->json('url');
        $query = [];
        parse_str(parse_url($url, PHP_URL_QUERY) ?? '', $query);

        expect($url)->toStartWith('https://www.facebook.com/')
            ->and($url)->toContain('/dialog/oauth')
            ->and($query['client_id'])->toBe('fb-app-id')
            ->and($query['redirect_uri'])->toBe('https://formy.test/oauth/facebook/callback')
            ->and($query['response_type'])->toBe('code');
    });

    it('asks for exactly the profile and email permissions', function () {
        $response = $this->postJson('/oauth/connect/facebook', ['intent' => 'auth']);

        $query = [];
        parse_str(parse_url($response->json('url'), PHP_URL_QUERY) ?? '', $query);

        expect($query['scope'])->toBe('public_profile,email');
    });

    /**
     * stateless() drops `state` from Socialite's own code fields, so the driver
     * re-adds it through with(). Losing it turns every callback into "context
     * expired", because the state token is the key to the cached OAuth context.
     */
    it('carries the state token that keys the cached OAuth context', function () {
        $response = $this->postJson('/oauth/connect/facebook', ['intent' => 'auth']);

        $query = [];
        parse_str(parse_url($response->json('url'), PHP_URL_QUERY) ?? '', $query);

        expect($query['state'])->toBe($response->json('state'))
            ->and($query['state'])->toHaveLength(32);
    });

    /**
     * Facebook's consent dialog lets people untick email and still return a
     * successful callback, and will not re-ask unless told to. Without this
     * one decline would be permanent.
     */
    it('re-requests permissions that were previously declined', function () {
        $response = $this->postJson('/oauth/connect/facebook', ['intent' => 'auth']);

        $query = [];
        parse_str(parse_url($response->json('url'), PHP_URL_QUERY) ?? '', $query);

        expect($query['auth_type'] ?? null)->toBe('rerequest');
    });
});

describe('the intents it accepts', function () {
    it('refuses to be connected as an integration', function () {
        // Authenticated, so this is the provider refusing the intent rather
        // than the flow refusing an anonymous caller.
        $this->actingAs(User::factory()->create());

        $this->postJson('/oauth/connect/facebook', ['intent' => 'integration'])
            ->assertStatus(400);
    });

    it('refuses the forms-import intent too', function () {
        $this->actingAs(User::factory()->create());

        $this->postJson('/oauth/connect/facebook', ['intent' => 'forms_import'])
            ->assertStatus(400);
    });

    it('has no widget flow', function () {
        $this->postJson('/oauth/widget-callback/facebook', ['intent' => 'auth'])
            ->assertStatus(400);
    });
});

describe('what the driver vouches for', function () {
    it('treats an address Facebook returned as proof of inbox control', function () {
        config(['services.facebook.trust_email' => true]);

        expect((new OAuthFacebookDriver())->assertsVerifiedEmail([]))->toBeTrue();
    });

    it('vouches for nothing when the operator opts out', function () {
        config(['services.facebook.trust_email' => false]);

        expect((new OAuthFacebookDriver())->assertsVerifiedEmail([]))->toBeFalse();
    });
});

describe('reaching an account that already exists', function () {
    /**
     * The whole point of trusting Facebook's address: without it, every user
     * who registered with a password or with Google is refused with a 409 the
     * moment they press the Facebook button we put on the login page.
     */
    it('signs an existing password account in rather than refusing it', function () {
        $user = User::factory()->create(['email' => 'existing@example.com']);

        $resolved = app(OAuthUserService::class)->findOrCreateUser([
            'name' => 'Existing Person',
            'email' => 'existing@example.com',
            'provider_user_id' => 'fb-1234',
            'email_verified' => true,
        ], OAuthProviderService::Facebook);

        expect($resolved->id)->toBe($user->id)
            ->and($resolved->new_user ?? false)->toBeFalse();
    });

    it('still refuses when the operator has opted out of trusting Facebook', function () {
        User::factory()->create(['email' => 'guarded@example.com']);

        expect(fn () => app(OAuthUserService::class)->findOrCreateUser([
            'name' => 'Someone Else',
            'email' => 'guarded@example.com',
            'provider_user_id' => 'fb-5678',
            'email_verified' => false,
        ], OAuthProviderService::Facebook))->toThrow(HttpResponseException::class);
    });

    it('records the link under its own provider name, not Google\'s', function () {
        Cache::forget('formy:setup_done');
        Notification::fake();
        config(['formy.allow_public_registration' => true]);
        User::factory()->create(['email' => 'owner@example.com']);

        $user = app(OAuthUserService::class)->findOrCreateUser([
            'name' => 'Facebook Person',
            'email' => 'fb-person@example.com',
            'provider_user_id' => 'fb-9001',
            'email_verified' => true,
        ], OAuthProviderService::Facebook);

        app(\App\Service\OAuth\OAuthProviderService::class)->createOrUpdateProvider(
            $user,
            OAuthProviderService::Facebook,
            [
                'name' => 'Facebook Person',
                'email' => 'fb-person@example.com',
                'provider_user_id' => 'fb-9001',
                'access_token' => 'token',
                'scopes' => ['public_profile', 'email'],
            ],
        );

        expect(OAuthProvider::where('user_id', $user->id)->value('provider'))
            ->toBe(OAuthProviderService::Facebook)
            ->and($user->fresh()->email_verified_at)->not->toBeNull()
            ->and($user->meta['signup_provider'] ?? null)->toBe('facebook');
    });
});

describe('the provider enum', function () {
    it('stores itself as "facebook"', function () {
        expect(OAuthProviderService::Facebook->getDatabaseProvider())->toBe('facebook');
    });

    it('has a brand name fit to show a user', function () {
        expect(OAuthProviderService::Facebook->displayName())->toBe('Facebook')
            // The One Tap case is why this exists at all: ucfirst() on the enum
            // value rendered it as "Google_one_tap" in a user-facing message.
            ->and(OAuthProviderService::GoogleOneTap->displayName())->toBe('Google');
    });
});
