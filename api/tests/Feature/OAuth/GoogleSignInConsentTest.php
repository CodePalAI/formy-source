<?php

use App\Integrations\Google\Sheets\SpreadsheetPicker;
use App\Integrations\OAuth\OAuthProviderService;
use App\Models\OAuthProvider;
use App\Models\User;
use App\Service\OAuth\OAuthProviderService as ProviderRows;
use App\Service\OAuth\OAuthUserDataService;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Tests\Helpers\OAuthBrowser;

uses()->group('oauth');

/**
 * Upstream asked Google for `prompt=consent` and `access_type=offline` on every
 * request, sign-in included. Each sign-in was therefore a fresh grant, and
 * Google answers a grant by emailing the user "You shared some Google Account
 * data with formy.co.il" — so every sign-in sent one.
 *
 * Only the connections Formy uses to call Google later need a refresh token.
 * A sign-in that stops asking for one gets none back, so it must also stop
 * overwriting the credentials an integration keeps on the same account row.
 */

beforeEach(function () {
    config([
        'services.google.client_id' => 'google-client-id',
        'services.google.client_secret' => 'google-client-secret',
        'services.google.redirect' => 'https://formy.test/oauth/google/callback',
    ]);
});

function googleAuthorizationQuery(string $intent): array
{
    $url = test()->postJson('/oauth/connect/google', ['intent' => $intent])->assertSuccessful()->json('url');
    parse_str(parse_url($url, PHP_URL_QUERY) ?? '', $query);

    return $query;
}

/**
 * What Google hands back for a repeat sign-in: a token for the identity scopes
 * and no refresh token, because no consent screen was shown.
 */
function repeatGoogleSignIn(array $overrides = []): array
{
    return [
        'name' => 'Owner Renamed',
        'email' => 'owner@example.com',
        'email_verified' => true,
        'provider_user_id' => 'google-owner',
        'access_token' => 'sign-in-access-token',
        'refresh_token' => null,
        'avatar' => null,
        'scopes' => ['openid', 'https://www.googleapis.com/auth/userinfo.profile', 'https://www.googleapis.com/auth/userinfo.email'],
        ...$overrides,
    ];
}

function connectedGoogleAccount(User $user): OAuthProvider
{
    return OAuthProvider::factory()->for($user)->create([
        'provider_user_id' => 'google-owner',
        'email' => 'owner@example.com',
        'name' => 'Owner',
        'access_token' => 'integration-access-token',
        'refresh_token' => 'integration-refresh-token',
        'updated_at' => now()->subHours(3),
    ]);
}

describe('the authorization request', function () {
    it('lets a returning user sign in without being asked to consent again', function () {
        $query = googleAuthorizationQuery('auth');

        expect($query['prompt'])->toBe('select_account')
            ->and($query)->not->toHaveKey('access_type')
            ->and(explode(' ', $query['scope']))->toEqualCanonicalizing(['openid', 'profile', 'email']);
    });

    it('still carries the state token that keys the cached OAuth context', function () {
        $response = $this->postJson('/oauth/connect/google', ['intent' => 'auth'])->assertSuccessful();
        parse_str(parse_url($response->json('url'), PHP_URL_QUERY) ?? '', $query);

        expect($query['state'])->toBe($response->json('state'));
    });

    it('still asks for consent and offline access where Formy calls Google later', function (string $intent, string $scope) {
        $this->actingAsUser();

        $query = googleAuthorizationQuery($intent);

        expect($query['prompt'])->toBe('consent select_account')
            ->and($query['access_type'])->toBe('offline')
            ->and(explode(' ', $query['scope']))->toContain($scope);
    })->with([
        'sheets and drive' => ['integration', SpreadsheetPicker::SCOPE],
        'forms import' => ['forms_import', 'https://www.googleapis.com/auth/forms.body.readonly'],
    ]);
});

describe('signing in to an account an integration runs on', function () {
    beforeEach(function () {
        Notification::fake();
        Http::preventStrayRequests();
    });

    it('keeps the credentials Sheets and Drive use, and their age', function () {
        $user = User::factory()->create(['email' => 'owner@example.com']);
        $connected = connectedGoogleAccount($user);
        $connectedAt = $connected->fresh()->updated_at->getTimestamp();

        $this->mock(OAuthUserDataService::class)->shouldReceive('extractFromRedirect')
            ->with(OAuthProviderService::Google)->andReturn(repeatGoogleSignIn());
        $state = OAuthBrowser::keep($this->postJson('/oauth/connect/google', ['intent' => 'auth'])->assertSuccessful())->json('state');
        $this->postJson(route('oauth.callback', 'google'), ['state' => $state, 'code' => 'synthetic-code'])
            ->assertSuccessful()
            ->assertJsonStructure(['token']);

        $row = OAuthProvider::where('user_id', $user->id)->sole();
        expect($row->id)->toBe($connected->id)
            ->and($row->access_token)->toBe('integration-access-token')
            ->and($row->refresh_token)->toBe('integration-refresh-token')
            ->and($row->scopes)->toContain(SpreadsheetPicker::SCOPE)
            // GoogleOAuthClient reads this as the access token's issue time.
            ->and($row->updated_at->getTimestamp())->toBe($connectedAt)
            ->and($row->name)->toBe('Owner Renamed');
    });

    it('keeps them through Google One Tap, which returns an ID token and no refresh token', function () {
        $user = User::factory()->create(['email' => 'owner@example.com']);
        $connected = connectedGoogleAccount($user);

        app(ProviderRows::class)->createOrUpdateProvider($user, OAuthProviderService::GoogleOneTap, repeatGoogleSignIn([
            'access_token' => 'header.one-tap-id-token.signature',
            'scopes' => ['openid', 'profile', 'email'],
        ]), signIn: true);

        $row = $connected->fresh();
        expect($row->access_token)->toBe('integration-access-token')
            ->and($row->refresh_token)->toBe('integration-refresh-token')
            ->and($row->scopes)->toContain(SpreadsheetPicker::SCOPE);
    });

    it('stores what it was given on the account row it creates', function () {
        $user = User::factory()->create(['email' => 'owner@example.com']);

        $row = app(ProviderRows::class)->createOrUpdateProvider($user, OAuthProviderService::Google, repeatGoogleSignIn(), signIn: true);

        expect($row->fresh()->access_token)->toBe('sign-in-access-token')
            ->and($row->fresh()->scopes)->toBe(repeatGoogleSignIn()['scopes']);
    });

    it('lets connecting an integration replace the credentials it holds', function () {
        $user = User::factory()->create(['email' => 'owner@example.com']);
        $connected = connectedGoogleAccount($user);

        app(ProviderRows::class)->createOrUpdateProvider($user, OAuthProviderService::Google, repeatGoogleSignIn([
            'access_token' => 'reconnected-access-token',
            'refresh_token' => 'reconnected-refresh-token',
            'scopes' => ['openid', 'profile', 'email', SpreadsheetPicker::SCOPE],
        ]));

        $row = $connected->fresh();
        expect($row->access_token)->toBe('reconnected-access-token')
            ->and($row->refresh_token)->toBe('reconnected-refresh-token')
            ->and($row->updated_at->getTimestamp())->toBeGreaterThan($connected->updated_at->getTimestamp());
    });
});
