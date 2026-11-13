<?php

use App\Integrations\OAuth\OAuthProviderService;
use App\Models\OAuthProvider;
use App\Models\User;
use App\Service\OAuth\OAuthBrowserBinding;
use App\Service\OAuth\OAuthContextService;
use App\Service\OAuth\OAuthUserDataService;
use Tests\Helpers\OAuthBrowser;

/*
 * FORMY-SEC-2. The state in a redirect OAuth flow is not a secret, so on its
 * own it lets a finished callback be replayed in someone else's browser: a
 * sign-in as the attacker (login CSRF), or the attacker's Google account
 * connected to the victim's workspace. Connect now binds the state to the
 * browser that asked for it with an HttpOnly nonce cookie, and a connection to
 * the account that started it. Both are checked before the token exchange.
 */

function bindingIdentity(): array
{
    return [
        'name' => 'Synthetic owner', 'email' => 'binding-owner@business-fixture.invalid',
        'email_verified' => true, 'provider_user_id' => 'synthetic-binding-owner',
        'access_token' => 'synthetic-access', 'refresh_token' => 'synthetic-refresh', 'avatar' => null, 'scopes' => [],
    ];
}

function expectNoTokenExchange(): void
{
    test()->mock(OAuthUserDataService::class)->shouldReceive('extractFromRedirect')->never();
}

function expectTokenExchange(): void
{
    test()->mock(OAuthUserDataService::class)->shouldReceive('extractFromRedirect')
        ->once()->with(OAuthProviderService::Google)->andReturn(bindingIdentity());
}

it('sets an HttpOnly, SameSite=Lax nonce cookie per state and keeps only its hash in the context', function () {
    $response = $this->postJson('/oauth/connect/google', ['intent' => 'auth'])->assertOk();
    $state = $response->json('state');

    $cookie = $response->getCookie(OAuthBrowserBinding::cookieName($state));
    expect($cookie)->not->toBeNull()
        ->and($cookie->isHttpOnly())->toBeTrue()
        ->and($cookie->getSameSite())->toBe('lax')
        ->and($cookie->getPath())->toBe('/')
        ->and($cookie->getDomain())->toBeNull()
        ->and($cookie->getExpiresTime())->toBeGreaterThan(time());

    $nonce = $cookie->getValue();
    $context = app(OAuthContextService::class)->getContext($state);
    expect($nonce)->toMatch('/^[0-9a-f]{64}$/')
        ->and($context[OAuthBrowserBinding::CONTEXT_KEY])->toBe(hash('sha256', $nonce))
        ->and(serialize($context))->not->toContain($nonce);
});

it('signs in when the browser that started the flow finishes it, and then deletes the cookie', function () {
    expectTokenExchange();
    $state = OAuthBrowser::keep($this->postJson('/oauth/connect/google', ['intent' => 'auth'])->assertOk())->json('state');

    $response = $this->postJson(route('oauth.callback', 'google'), ['state' => $state, 'code' => 'synthetic-code'])
        ->assertOk()->assertJsonStructure(['token']);

    expect($response->getCookie(OAuthBrowserBinding::cookieName($state), false)->getExpiresTime())->toBeLessThan(time())
        ->and(app(OAuthContextService::class)->getContext($state))->toBeNull();
});

it('refuses a callback from a browser without the cookie, before any token exchange', function () {
    expectNoTokenExchange();
    $state = $this->postJson('/oauth/connect/google', ['intent' => 'auth'])->assertOk()->json('state');

    $this->postJson(route('oauth.callback', 'google'), ['state' => $state, 'code' => 'synthetic-code'])
        ->assertForbidden()
        ->assertJsonPath('error', 'oauth_browser_mismatch')
        ->assertJsonPath('message', __('messages.oauth.browser_mismatch'));

    expect(User::count())->toBe(0)->and(OAuthProvider::count())->toBe(0);
});

it('refuses a wrong nonce, and a nonce that belongs to another state', function () {
    expectNoTokenExchange();
    $attacker = $this->postJson('/oauth/connect/google', ['intent' => 'auth'])->assertOk()->json('state');
    $victim = $this->postJson('/oauth/connect/google', ['intent' => 'auth'])->assertOk();
    $victimNonce = $victim->getCookie(OAuthBrowserBinding::cookieName($victim->json('state')))->getValue();

    // The victim's browser holds the cookie for its own flow only.
    $this->withCredentials()->withCookie(OAuthBrowserBinding::cookieName($victim->json('state')), $victimNonce);
    $this->postJson(route('oauth.callback', 'google'), ['state' => $attacker, 'code' => 'attacker-code'])
        ->assertForbidden()->assertJsonPath('error', 'oauth_browser_mismatch');

    // A forged cookie under the attacker state's own name.
    $this->withCookie(OAuthBrowserBinding::cookieName($attacker), $victimNonce);
    $this->postJson(route('oauth.callback', 'google'), ['state' => $attacker, 'code' => 'attacker-code'])
        ->assertForbidden()->assertJsonPath('error', 'oauth_browser_mismatch');

    expect(User::count())->toBe(0);
});

it('refuses a context that carries no browser binding at all', function () {
    expectNoTokenExchange();
    $state = app(OAuthContextService::class)->storeContext(['intent' => 'auth']);
    $this->withCredentials()->withCookie(OAuthBrowserBinding::cookieName($state), str_repeat('a', 64));

    $this->postJson(route('oauth.callback', 'google'), ['state' => $state, 'code' => 'synthetic-code'])
        ->assertForbidden()->assertJsonPath('error', 'oauth_browser_mismatch');
});

describe('connecting an account', function () {
    it('connects it for the account that started the connection', function (string $intent) {
        expectTokenExchange();
        $owner = User::factory()->create();
        $this->actingAs($owner);
        $state = OAuthBrowser::keep($this->postJson('/oauth/connect/google', ['intent' => $intent])->assertOk())->json('state');

        $this->postJson(route('oauth.callback', 'google'), ['state' => $state, 'code' => 'synthetic-code'])
            ->assertOk()->assertJsonStructure(['provider']);

        expect(OAuthProvider::where('user_id', $owner->id)->count())->toBe(1);
    })->with(['integration', 'forms_import']);

    it('refuses a callback signed in as a different account, and connects nothing', function (string $intent) {
        expectNoTokenExchange();
        $owner = User::factory()->create();
        $other = User::factory()->create();
        $this->actingAs($owner);
        $state = OAuthBrowser::keep($this->postJson('/oauth/connect/google', ['intent' => $intent])->assertOk())->json('state');

        $this->actingAs($other);
        $this->postJson(route('oauth.callback', 'google'), ['state' => $state, 'code' => 'synthetic-code'])
            ->assertForbidden()
            ->assertJsonPath('error', 'oauth_initiator_mismatch')
            ->assertJsonPath('message', __('messages.oauth.initiator_mismatch'));

        expect(OAuthProvider::count())->toBe(0)
            ->and(app(OAuthContextService::class)->getContext($state))->not->toBeNull();
    })->with(['integration', 'forms_import']);

    it('refuses a callback once signed out, and connects nothing', function () {
        expectNoTokenExchange();
        $owner = User::factory()->create();
        $this->actingAs($owner);
        $state = OAuthBrowser::keep($this->postJson('/oauth/connect/google', ['intent' => 'integration'])->assertOk())->json('state');

        auth()->forgetGuards();
        $this->postJson(route('oauth.callback', 'google'), ['state' => $state, 'code' => 'synthetic-code'])
            ->assertUnauthorized();

        expect(OAuthProvider::count())->toBe(0);
    });

    it('refuses a connection context that names no account', function () {
        expectNoTokenExchange();
        $owner = User::factory()->create();
        $this->actingAs($owner);
        $state = OAuthBrowser::state(['intent' => 'integration']);

        $this->postJson(route('oauth.callback', 'google'), ['state' => $state, 'code' => 'synthetic-code'])
            ->assertForbidden()->assertJsonPath('error', 'oauth_initiator_mismatch');

        expect(OAuthProvider::count())->toBe(0);
    });
});
