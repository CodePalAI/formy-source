<?php

use App\Models\Mcp\McpAccessToken;
use App\Models\Mcp\McpAuthCode;
use App\Models\Mcp\McpOAuthClient;
use App\Models\Mcp\McpOAuthPrincipal;
use App\Models\Mcp\McpRefreshFamily;
use App\Models\Mcp\McpRefreshToken;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpCredentialReference;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpRevocationService;
use Illuminate\Support\Facades\DB;
use Tests\Helpers\McpOAuth;

beforeEach(fn () => McpOAuth::configure());

it('consumes authorization codes once and does not consume a failed PKCE or recipient exchange', function () {
    [, $browser] = McpOAuth::login();
    $client = McpOAuth::client();
    $code = McpOAuth::code($client, $browser);
    McpOAuth::exchange($client, $code, ['code_verifier' => str_repeat('x', 64)])->assertBadRequest();
    McpOAuth::exchange($client, $code, ['resource' => 'https://different.example.test/mcp'])->assertBadRequest();
    expect(McpAuthCode::query()->firstOrFail()->revoked)->toBeFalse();
    $tokens = McpOAuth::exchange($client, $code)->assertOk()->json();
    McpOAuth::exchange($client, $code)->assertBadRequest()->assertJsonPath('error', 'invalid_grant');
    McpOAuth::resource($tokens['access_token'])->assertOk();
    $this->assertDatabaseCount('mcp_oauth_access_tokens', 1);
});

it('rejects expired authorization codes without issuing credentials', function () {
    [, $browser] = McpOAuth::login();
    $client = McpOAuth::client();
    $code = McpOAuth::code($client, $browser);
    McpAuthCode::query()->update(['expires_at' => now()->subSecond()]);
    McpOAuth::exchange($client, $code)->assertBadRequest();
    $this->assertDatabaseCount('mcp_oauth_access_tokens', 0);
});

it('rotates refresh tokens and durably revokes the whole family on replay after rollback', function () {
    [, $browser] = McpOAuth::login();
    $client = McpOAuth::client();
    $tokens = McpOAuth::tokens($client, $browser);
    $family = McpRefreshFamily::query()->firstOrFail();
    $absoluteExpiry = $family->expires_at->timestamp;
    $rotated = McpOAuth::refresh($client, $tokens['refresh_token'])->assertOk()->json();
    expect($rotated['refresh_token'])->not->toBe($tokens['refresh_token'])
        ->and($family->fresh()->expires_at->timestamp)->toBe($absoluteExpiry);
    McpOAuth::resource($tokens['access_token'])->assertUnauthorized();
    McpOAuth::resource($rotated['access_token'])->assertOk();
    McpOAuth::refresh($client, $tokens['refresh_token'])->assertBadRequest()->assertJsonPath('error', 'invalid_grant');
    expect($family->fresh()->revocation_reason)->toBe('refresh_replay')
        ->and(McpAccessToken::query()->where('revoked', false)->count())->toBe(0)
        ->and(McpRefreshToken::query()->where('revoked', false)->count())->toBe(0);
    McpOAuth::resource($rotated['access_token'])->assertUnauthorized();
    McpOAuth::refresh($client, $rotated['refresh_token'])->assertBadRequest();
});

it('does not let a different client or resource consume or revoke a refresh token', function () {
    [, $browser] = McpOAuth::login();
    $client = McpOAuth::client();
    $other = McpOAuth::client();
    $tokens = McpOAuth::tokens($client, $browser);
    McpOAuth::refresh($other, $tokens['refresh_token'])->assertBadRequest();
    McpOAuth::refresh($client, $tokens['refresh_token'], ['resource' => 'https://other.example.test/mcp'])->assertBadRequest();
    McpOAuth::formPost('/mcp/oauth/revoke', ['client_id' => $other['client_id'], 'token' => $tokens['refresh_token']])->assertOk();
    McpOAuth::refresh($client, $tokens['refresh_token'])->assertOk();
});

it('permits scope attenuation on refresh but never re-expansion', function () {
    [, $browser] = McpOAuth::login();
    $client = McpOAuth::client();
    $tokens = McpOAuth::tokens($client, $browser);
    $reduced = McpOAuth::refresh($client, $tokens['refresh_token'], ['scope' => 'mcp:use'])->assertOk()->json();
    expect($reduced['scope'])->toBe('mcp:use');
    McpOAuth::refresh($client, $reduced['refresh_token'], ['scope' => 'mcp:use account.read'])
        ->assertBadRequest()->assertJsonPath('error', 'invalid_scope');
    McpOAuth::resource($reduced['access_token'])->assertOk()->assertJsonPath('token_scopes', ['mcp:use']);
});

it('bounds access refresh-idle and absolute-family expiry', function (string $expired) {
    [, $browser] = McpOAuth::login();
    $client = McpOAuth::client();
    $tokens = McpOAuth::tokens($client, $browser);
    match ($expired) {
        'access' => McpAccessToken::query()->update(['expires_at' => now()->subSecond()]),
        'refresh' => McpRefreshToken::query()->update(['expires_at' => now()->subSecond()]),
        'idle' => McpRefreshFamily::query()->update(['last_used_at' => now()->subDays(8)]),
        'absolute' => McpRefreshFamily::query()->update(['expires_at' => now()->subSecond()]),
    };
    if ($expired !== 'refresh') {
        McpOAuth::resource($tokens['access_token'])->assertUnauthorized();
    }
    $refresh = McpOAuth::refresh($client, $tokens['refresh_token']);
    $expired === 'access' ? $refresh->assertOk() : $refresh->assertBadRequest();
})->with(['access', 'refresh', 'idle', 'absolute']);

it('rechecks every persisted credential binding instead of accepting a valid JWT alone', function (string $mismatch) {
    [$user, $browser] = McpOAuth::login();
    $client = McpOAuth::client();
    $tokens = McpOAuth::tokens($client, $browser);
    $other = McpOAuth::client();
    match ($mismatch) {
        'client_provider' => McpOAuthClient::query()->whereKey($client['client_id'])->update(['provider' => 'users']),
        'client_revoked' => McpOAuthClient::query()->whereKey($client['client_id'])->update(['revoked' => true]),
        'token_client' => McpAccessToken::query()->update(['client_id' => $other['client_id']]),
        'token_scopes' => McpAccessToken::query()->update(['scopes' => ['mcp:use']]),
        'principal_client' => McpOAuthPrincipal::query()->update(['client_id' => $other['client_id']]),
        'resource' => McpOAuthPrincipal::query()->update(['resource_url' => 'https://other.example.test/mcp']),
        'issuer' => McpOAuthPrincipal::query()->update(['issuer' => 'https://other.example.test']),
        'consent_version' => DB::table('mcp_connections')->update(['consent_version' => 2]),
        'consent_hash' => DB::table('mcp_consents')->update(['authority_hash' => str_repeat('0', 64)]),
        'consent_expired' => DB::table('mcp_consents')->update(['expires_at' => now()->subSecond()]),
        'principal_revoked' => McpOAuthPrincipal::query()->update(['revoked_at' => now()]),
        'actor_blocked' => $user->update(['blocked_at' => now()]),
        'actor_deleted' => $user->delete(),
        'actor_password' => $user->update(['password' => bcrypt('different-password')]),
        'actor_email' => $user->update(['email' => 'different@example.test']),
    };
    McpOAuth::resource($tokens['access_token'])->assertUnauthorized()->assertHeader('Cache-Control', 'no-store, private');
    McpOAuth::refresh($client, $tokens['refresh_token'])->assertClientError();
})->with([
    'client_provider', 'client_revoked', 'token_client', 'token_scopes', 'principal_client',
    'resource', 'issuer', 'consent_version', 'consent_hash', 'consent_expired',
    'principal_revoked', 'actor_blocked', 'actor_deleted', 'actor_password', 'actor_email',
]);

it('revalidates immutable request identity and does not retain it in the application container', function () {
    [$user, $browser] = McpOAuth::login();
    $tokens = McpOAuth::tokens(McpOAuth::client(), $browser);
    $context = McpOAuth::context($tokens['access_token']);
    $context->actor()->id = $user->id + 1;
    $context->principal()->client_id = 'modified';
    expect($context->identifiers()['user_id'])->toBe($user->id)
        ->and($context->identifiers()['client_id'])->not->toBe('modified');
    McpOAuth::resource($tokens['access_token'])->assertOk();
    expect(fn () => app(McpCredentialContext::class))->toThrow(McpOAuthException::class);
    McpOAuth::resource('')->assertUnauthorized();
    app(McpRevocationService::class)->connection($tokens['connection_id']);
    expect(fn () => app(McpCredentialValidator::class)->revalidate($context))->toThrow(McpOAuthException::class);
});

it('revokes owned access or refresh credentials without becoming a token-existence oracle', function (string $kind) {
    [, $browser] = McpOAuth::login();
    $client = McpOAuth::client();
    $tokens = McpOAuth::tokens($client, $browser);
    McpOAuth::formPost('/mcp/oauth/revoke', [
        'client_id' => $client['client_id'], 'token' => $tokens[$kind],
    ])->assertOk()->assertContent('');
    McpOAuth::resource($tokens['access_token'])->assertUnauthorized();
    McpOAuth::refresh($client, $tokens['refresh_token'])->assertBadRequest();
    McpOAuth::formPost('/mcp/oauth/revoke', ['client_id' => $client['client_id'], 'token' => 'not-a-token'])
        ->assertOk()->assertContent('');
})->with(['access_token', 'refresh_token']);

it('keeps issuance shutdown separate from disconnect and revocation authority', function () {
    [, $browser] = McpOAuth::login();
    $client = McpOAuth::client();
    $tokens = McpOAuth::tokens($client, $browser);
    config(['mcp.formy.oauth.issuance_enabled' => false]);
    McpOAuth::refresh($client, $tokens['refresh_token'])->assertStatus(503);
    McpOAuth::browser($browser, 'GET', '/mcp/connections')->assertOk();
    McpOAuth::browser($browser, 'DELETE', '/mcp/connections/'.$tokens['connection_id'])->assertNoContent();
    McpOAuth::resource($tokens['access_token'])->assertUnauthorized();
    config(['mcp.formy.oauth.enabled' => false]);
    McpOAuth::browser($browser, 'GET', '/mcp/connections')->assertNotFound();
});

it('revalidates persisted nonsecret references without granting expiry-independent job authority', function () {
    [, $browser] = McpOAuth::login();
    $tokens = McpOAuth::tokens(McpOAuth::client(), $browser);
    $context = McpOAuth::context($tokens['access_token']);
    $reference = McpCredentialReference::fromContext($context);
    $validator = app(McpCredentialValidator::class);
    expect($validator->fromReference($reference)->identifiers())->toBe($context->identifiers())
        ->and(json_encode($reference, JSON_THROW_ON_ERROR))->not->toContain($tokens['access_token'], $tokens['refresh_token']);
    $forged = new McpCredentialReference(
        $reference->identifiers,
        $reference->tokenId,
        $reference->familyId,
        $reference->tokenScopes,
        str_repeat('0', 64)
    );
    expect(fn () => $validator->fromReference($forged))->toThrow(McpOAuthException::class);
    McpAccessToken::query()->whereKey($reference->tokenId)->update(['expires_at' => now()->subSecond()]);
    expect(fn () => $validator->fromReference($reference))->toThrow(McpOAuthException::class);
    McpOAuth::browser($browser, 'GET', '/mcp/connections/'.$tokens['connection_id'])
        ->assertOk()->assertJsonPath('reauthorization_required', false);
    McpRefreshToken::query()->where('family_id', $reference->familyId)->update(['expires_at' => now()->subSecond()]);
    McpOAuth::browser($browser, 'GET', '/mcp/connections/'.$tokens['connection_id'])
        ->assertOk()->assertJsonPath('reauthorization_required', true);
});
