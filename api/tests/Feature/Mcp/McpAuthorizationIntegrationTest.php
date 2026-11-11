<?php

use App\Http\Middleware\Mcp\AuthenticateMcp;
use App\Models\Mcp\McpAccessToken;
use App\Models\Mcp\McpConsent;
use App\Models\UserWorkspace;
use App\Service\Mcp\Auth\McpAuthorizationTarget;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpCredentialReference;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpGrantAuthorizer;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Laravel\Mcp\Enums\MetaKey;
use Tests\Helpers\McpOAuth;

beforeEach(fn () => McpOAuth::configure());

function mcpRevalidationRequest(string $token, Closure $callback)
{
    config(['mcp.formy.enabled' => true]);
    Route::post('/mcp', function (Request $request) use ($callback) {
        $callback(McpCredentialContext::fromRequest($request));

        return response()->json(['jsonrpc' => '2.0', 'id' => 1, 'result' => (object) []]);
    })->middleware(AuthenticateMcp::class)->name('mcp.resource');
    Route::getRoutes()->refreshNameLookups();
    McpOAuth::resetAuth();

    return test()->postJson('/mcp', [
        'jsonrpc' => '2.0', 'id' => 1, 'method' => 'ping',
        'params' => ['_meta' => [
            MetaKey::PROTOCOL_VERSION->value => '2026-07-28',
            MetaKey::CLIENT_CAPABILITIES->value => (object) [],
            MetaKey::CLIENT_INFO->value => ['name' => 'oauth-revalidation-fixture', 'version' => '1'],
        ]],
    ], [
        'Authorization' => 'Bearer '.$token,
        'Accept' => 'application/json, text/event-stream',
        'MCP-Protocol-Version' => '2026-07-28',
        'MCP-Method' => 'ping',
    ]);
}

it('normalizes post-guard lifecycle failures to safe challenged resource authentication errors', function (string $change) {
    [$user, $browser] = McpOAuth::login();
    $workspace = $this->createUserWorkspace($user);
    $client = McpOAuth::client();
    $tokens = McpOAuth::tokens($client, $browser, [
        'account_grants' => [],
        'workspaces' => [['workspace_id' => $workspace->id, 'grants' => ['workspaces.read'], 'forms' => null]],
    ], ['scope' => 'mcp:use workspaces.read']);
    $entered = false;
    $response = mcpRevalidationRequest($tokens['access_token'], function ($context) use ($change, $user, $workspace, &$entered) {
        $entered = true;
        match ($change) {
            'membership' => UserWorkspace::query()->where('workspace_id', $workspace->id)->where('user_id', $user->id)->delete(),
            'consent' => DB::table('mcp_consents')->update(['expires_at' => now()->subSecond()]),
            'security' => $user->update(['email' => 'changed@example.test']),
            'access' => McpAccessToken::query()->update(['expires_at' => now()->subSecond()]),
        };
        app(McpCredentialValidator::class)->revalidate($context);
    });

    expect($entered)->toBeTrue();
    $response->assertUnauthorized()
        ->assertJsonPath('error', 'invalid_token')
        ->assertHeader('WWW-Authenticate', 'Bearer resource_metadata="https://formy-mcp.example.test/.well-known/oauth-protected-resource/mcp", error="invalid_token"');
    expect($response->headers->get('Cache-Control'))->toContain('no-store');
    McpOAuth::refresh($client, $tokens['refresh_token'])->assertStatus($change === 'access' ? 200 : 400);
})->with(['membership', 'consent', 'security', 'access']);

it('keeps configuration and domain grant failures distinct from resource authentication failures', function (string $failure) {
    [, $browser] = McpOAuth::login();
    $tokens = McpOAuth::tokens(McpOAuth::client(), $browser);
    $response = mcpRevalidationRequest($tokens['access_token'], function ($context) use ($failure) {
        if ($failure === 'configuration') {
            config(['mcp.formy.resource_url' => null]);
            app(McpCredentialValidator::class)->revalidate($context);
        }
        if ($failure === 'challenge_configuration') {
            config(['mcp.formy.resource_url' => null]);
            throw new McpOAuthException('invalid_token', 401);
        }

        throw new McpOAuthException('insufficient_scope', 403);
    });

    $response->assertStatus($failure === 'grant' ? 403 : 503)
        ->assertJsonPath('error', $failure === 'grant' ? 'insufficient_scope' : 'server_error')
        ->assertHeaderMissing('WWW-Authenticate');
})->with(['configuration', 'challenge_configuration', 'grant']);

it('accepts reordered persisted identifier objects without relaxing their closed typed identity', function () {
    [, $browser] = McpOAuth::login();
    $tokens = McpOAuth::tokens(McpOAuth::client(), $browser);
    $context = McpOAuth::context($tokens['access_token']);
    $reference = new McpCredentialReference(
        array_reverse($context->identifiers(), true),
        $context->tokenId,
        $context->familyId,
        $context->tokenScopes,
        $context->authorityFingerprint()
    );
    expect(app(McpCredentialValidator::class)->fromReference($reference)->identifiers())->toBe($context->identifiers());
    McpAccessToken::query()->whereKey($context->tokenId)->update(['expires_at' => now()->subSecond()]);
    expect(fn () => app(McpCredentialValidator::class)->fromReference($reference))->toThrow(McpOAuthException::class, 'invalid_token');
});

it('rejects missing extra and differently typed reference identifiers', function (string $change) {
    [, $browser] = McpOAuth::login();
    $tokens = McpOAuth::tokens(McpOAuth::client(), $browser);
    $context = McpOAuth::context($tokens['access_token']);
    $ids = $context->identifiers();
    match ($change) {
        'user_type' => $ids['user_id'] = (string) $ids['user_id'],
        'version_type' => $ids['consent_version'] = (string) $ids['consent_version'],
        'uuid_type' => $ids['connection_id'] = 123,
        'extra' => $ids['ignored'] = 'not-authority',
        'missing' => $ids = array_diff_key($ids, ['policy_version' => true]),
        'different_value' => $ids['policy_version']++,
    };

    expect(fn () => app(McpCredentialValidator::class)->fromReference(new McpCredentialReference(
        $ids,
        $context->tokenId,
        $context->familyId,
        $context->tokenScopes,
        $context->authorityFingerprint()
    )))->toThrow(McpOAuthException::class, 'invalid_token');
})->with(['user_type', 'version_type', 'uuid_type', 'extra', 'missing', 'different_value']);

it('requires a canonical primary target independent of its position among authorized targets', function (bool $reverse) {
    [$user, $browser] = McpOAuth::login();
    $source = $this->createUserWorkspace($user);
    $destination = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $source);
    $tokens = McpOAuth::tokens(McpOAuth::client(), $browser, [
        'account_grants' => [],
        'workspaces' => [
            ['workspace_id' => $source->id, 'grants' => ['forms.lifecycle.manage'], 'forms' => [['form_id' => $form->id, 'field_ids' => null]]],
            ['workspace_id' => $destination->id, 'grants' => ['forms.lifecycle.manage'], 'forms' => null],
        ],
    ], ['scope' => 'mcp:use forms.lifecycle.manage']);
    $targets = [McpAuthorizationTarget::form($form), McpAuthorizationTarget::workspace($destination)];
    McpOAuth::policy('forms.move', fn () => new McpOperationAuthorization($reverse ? array_reverse($targets) : $targets));

    expect(app(McpGrantAuthorizer::class)->authorize(McpOAuth::context($tokens['access_token']), 'forms.move', [])->requiresApproval)
        ->toBeTrue();
})->with([false, true]);

it('rejects an all-account target that does not satisfy canonical form semantics', function () {
    [, $browser] = McpOAuth::login();
    $tokens = McpOAuth::tokens(McpOAuth::client(), $browser, [
        'account_grants' => ['forms.metadata.read'], 'workspaces' => [],
    ], ['scope' => 'mcp:use forms.metadata.read']);
    McpOAuth::policy('forms.read', fn () => new McpOperationAuthorization([McpAuthorizationTarget::account()]));

    expect(fn () => app(McpGrantAuthorizer::class)->authorize(McpOAuth::context($tokens['access_token']), 'forms.read', []))
        ->toThrow(McpOAuthException::class, 'access_denied');
    expect(McpConsent::query()->count())->toBe(1);
});
