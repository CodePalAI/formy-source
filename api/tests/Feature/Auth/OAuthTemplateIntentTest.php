<?php

use App\Integrations\OAuth\OAuthProviderService;
use App\Models\User;
use App\Service\OAuth\OAuthContextService;
use App\Service\OAuth\OAuthUserDataService;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Tests\Helpers\OAuthBrowser;

beforeEach(function () {
    Notification::fake();
    Http::preventStrayRequests();
    config(['formy.allow_public_registration' => true]);
    User::factory()->create(['email' => 'existing-owner@example.com']);
    $this->mock(OAuthUserDataService::class)->shouldReceive('extractFromRedirect')
        ->with(OAuthProviderService::Google)->andReturn([
            'name' => 'Template buyer', 'email' => 'template-buyer@example.com',
            'email_verified' => true, 'provider_user_id' => 'synthetic-template-buyer',
            'access_token' => 'synthetic-access', 'refresh_token' => null, 'avatar' => null, 'scopes' => [],
        ]);
});

it('bounds registration context before caching and returns it after detached OAuth', function () {
    $redirect = $this->postJson('/oauth/connect/google', [
        'intent' => 'auth',
        'intention' => '/register?template=price-quote-form-template&ref=compare_jotform&plan=pro&yearly=true&email=private@example.test&redirect=/forms/private/edit',
    ])->assertSuccessful();
    $state = OAuthBrowser::keep($redirect)->json('state');
    $expected = '/register?template=price-quote-form-template&ref=compare_jotform&plan=pro&yearly=true';
    expect(app(OAuthContextService::class)->getContext($state)['intention'])->toBe($expected);
    $this->postJson(route('oauth.callback', 'google'), ['state' => $state, 'code' => 'synthetic-code'])
        ->assertSuccessful()->assertJsonPath('auth_intention', $expected)->assertJsonPath('new_user', true);
    expect(app(OAuthContextService::class)->getContext($state))->toBeNull();
});

it('keeps selection context on a two-factor response without issuing a full token', function (bool $existingToken) {
    $user = User::factory()->create(['email' => 'template-buyer@example.com']);
    $token = $existingToken ? auth('api')->login($user) : null;
    if ($token !== null) {
        $this->withToken($token);
    }
    $this->mock(\App\Service\Auth\TwoFactorAuthService::class, function ($mock) {
        $mock->shouldReceive('requiresVerification')->once()->andReturn(true);
        $mock->shouldReceive('storePendingAuth')->once()->andReturn('synthetic-pending-token');
    });
    $state = OAuthBrowser::state([
        'intent' => 'auth', 'intention' => '/register?template=price-quote-form-template&ref=compare_tally',
    ]);
    $this->postJson(route('oauth.callback', 'google'), ['state' => $state, 'code' => 'synthetic-code'])
        ->assertStatus(422)->assertJsonPath('requires_2fa', true)
        ->assertJsonPath('auth_intention', '/register?template=price-quote-form-template&ref=compare_tally')
        ->assertJsonMissingPath('token');
    $this->assertGuest('api');
    if ($token !== null) {
        expect(fn () => auth('api')->setToken($token)->payload())
            ->toThrow(\Tymon\JWTAuth\Exceptions\TokenBlacklistedException::class);
    } else {
        expect(auth('api')->getToken())->toBeNull();
    }
})->with([false, true]);

it('does not replay expired selection context', function () {
    $state = OAuthBrowser::state([
        'intent' => 'auth', 'intention' => '/register?template=price-quote-form-template',
    ]);
    $this->travel(6)->minutes();
    $this->postJson(route('oauth.callback', 'google'), ['state' => $state, 'code' => 'synthetic-code'])->assertStatus(419);
    expect(User::where('email', 'template-buyer@example.com')->exists())->toBeFalse();
});

it('never stores unsafe or duplicate source identifiers in auth context', function (string $intention, ?string $expected) {
    $response = $this->postJson('/oauth/connect/google', ['intent' => 'auth', 'intention' => $intention])->assertSuccessful();
    expect(app(OAuthContextService::class)->getContext($response->json('state'))['intention'])->toBe($expected);
})->with([
    ['/forms/private/edit?template=public', null],
    ['https://evil.example/register?template=public', null],
    ['/register?template=one&template=two', '/register'],
    ['/register?template=public%0A&ref=private-person', '/register'],
    ['/register?template=public?private', '/register'],
]);

it('keeps integration destinations outside the auth allowlist unchanged', function () {
    $this->actingAsUser();
    $response = $this->postJson('/oauth/connect/google', [
        'intent' => 'integration', 'intention' => '/settings/connections', 'autoClose' => true,
    ])->assertSuccessful();
    expect(app(OAuthContextService::class)->getContext($response->json('state'))['intention'])->toBe('/settings/connections');
});
