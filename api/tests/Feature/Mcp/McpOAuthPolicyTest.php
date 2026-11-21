<?php

use App\Models\Mcp\McpAuthorizationRequest;
use App\Models\Mcp\McpConnection;
use App\Models\Mcp\McpConsent;
use App\Models\Mcp\McpOAuthPolicyState;
use App\Service\Mcp\Auth\McpCredentialReference;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpExecutionGrantValidator;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpOAuthPolicy;
use App\Service\Mcp\Auth\McpOAuthPolicyLifecycle;
use App\Service\Mcp\Operations\EffectExecutors;
use App\Service\Mcp\Operations\OutboxWorker;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpOperations;
use Tests\Helpers\McpOperationTestExecutor;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    McpOperations::configure(durable: true);
    McpOperations::schema();
    app()->instance(McpOperationTestExecutor::class, new McpOperationTestExecutor());
    app(EffectExecutors::class)->register('test.delivery', app(McpOperationTestExecutor::class));
});

it('never bootstraps missing issuer state from a credential reader or existing registration', function () {
    $fixture = McpOperations::fixture();
    McpOAuthPolicyState::query()->delete();
    expect(fn () => app(McpCredentialValidator::class)->revalidate($fixture['context']))->toThrow(McpOAuthException::class, 'temporarily_unavailable');
    expect(fn () => app(McpOAuthPolicyLifecycle::class)->initializeEmpty())->toThrow(LogicException::class);
    $this->assertDatabaseCount('mcp_oauth_policy_state', 0);
    $this->assertDatabaseCount('mcp_connections', 1);
});

it('quiesces pending code refresh live reference and committed worker authority without retrofitting proposals', function () {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    $reference = McpCredentialReference::fromContext($fixture['context']);
    $code = McpOAuth::code($fixture['client'], $fixture['browser']);
    $pending = McpOAuth::begin($fixture['client']);
    $raw = McpAuthorizationRequest::query()->findOrFail($pending['request_id'])->getRawOriginal('parameters');
    $frozen = $operation->only(['request_hash', 'proposal_hash', 'binding_hash', 'expires_at', 'execution_targets_hash', 'execution_authority_version']);
    $lifecycle = app(McpOAuthPolicyLifecycle::class);
    $lifecycle->quiesce();
    expect(McpOAuthPolicyState::query()->firstOrFail()->phase)->toBe('quiesced')
        ->and(McpAuthorizationRequest::query()->findOrFail($pending['request_id'])->consumed_at)->not->toBeNull()
        ->and(McpAuthorizationRequest::query()->findOrFail($pending['request_id'])->getRawOriginal('parameters'))->toBe($raw);
    McpOAuth::exchange($fixture['client'], $code)->assertStatus(503);
    McpOAuth::refresh($fixture['client'], $fixture['tokens']['refresh_token'])->assertStatus(503);
    expect(fn () => app(McpCredentialValidator::class)->fromReference($reference))->toThrow(McpOAuthException::class)
        ->and(fn () => app(McpExecutionGrantValidator::class)->forOperation($operation))->toThrow(McpOAuthException::class);
    expect($lifecycle->retireAuthority())->toBe(2);
    $lifecycle->publishProfiles();
    $lifecycle->activate();
    expect($operation->fresh()->only(array_keys($frozen)))->toEqual($frozen)
        ->and($operation->fresh()->executionGrant->revoked_at)->not->toBeNull();
    expect(fn () => app(McpCredentialValidator::class)->fromReference($reference))->toThrow(McpOAuthException::class);
    McpOAuth::exchange($fixture['client'], $code)->assertBadRequest();
    McpOAuth::refresh($fixture['client'], $fixture['tokens']['refresh_token'])->assertBadRequest();
    foreach ($operation->effects as $effect) {
        app(OutboxWorker::class)->run($effect->id);
    }
    $this->assertDatabaseCount('mcp_test_provider_effects', 0);
    $new = McpOAuth::tokens($fixture['client'], $fixture['browser']);
    expect($new['connection_id'])->not->toBe($fixture['tokens']['connection_id']);
    McpOAuth::resource($new['access_token'])->assertOk();
});

it('requires actual policy2 retirement before policy3 activation and never revives it on a second cutover', function () {
    [, $browser] = McpOAuth::login();
    $client = McpOAuth::client();
    $tokens = McpOAuth::tokens($client, $browser);
    $consent = McpConsent::query()->firstOrFail();
    $frozen = $consent->only(['authority', 'authority_hash', 'actor_security_stamp', 'expires_at']);
    McpConsent::query()->whereKey($consent->id)->update(['policy_version' => 2]);
    McpOAuthPolicyState::query()->update(['policy_version' => 2]);
    $lifecycle = app(McpOAuthPolicyLifecycle::class);
    $lifecycle->quiesce();
    $lifecycle->publishProfiles();
    expect(fn () => $lifecycle->activate())->toThrow(LogicException::class, 'Retire previous OAuth authority');
    expect($lifecycle->retireAuthority())->toBe(1);
    $lifecycle->activate();
    McpOAuth::resource($tokens['access_token'])->assertUnauthorized();
    $lifecycle->quiesce();
    $lifecycle->publishProfiles();
    $lifecycle->activate();
    McpOAuth::resource($tokens['access_token'])->assertUnauthorized();
    expect($consent->fresh()->policy_version)->toBe(2)
        ->and($consent->fresh()->only(array_keys($frozen)))->toEqual($frozen);
});

it('does not retrofit a pre-policy3 pending envelope even if its public UUID still exists', function () {
    [, $browser] = McpOAuth::login();
    $pending = McpOAuth::begin(McpOAuth::client());
    $record = McpAuthorizationRequest::query()->findOrFail($pending['request_id']);
    $envelope = $record->parameters;
    unset($envelope['policy_version'], $envelope['policy_revision'], $envelope['client_binding']);
    $record->forceFill(['parameters' => $envelope])->save();
    $raw = $record->getRawOriginal('parameters');
    McpOAuth::browser($browser, 'POST', '/mcp/consent-requests/'.$record->id.'/bind', ['handoff' => $pending['handoff']])
        ->assertConflict()->assertJsonPath('error', 'consent_conflict');
    expect($record->fresh()->getRawOriginal('parameters'))->toBe($raw);
    $this->assertDatabaseCount('mcp_connections', 0);
});

it('refuses issuer or resource retargeting until old sources have been retired', function () {
    [, $browser] = McpOAuth::login();
    $tokens = McpOAuth::tokens(McpOAuth::client(), $browser);
    config(['mcp.formy.resource_url' => 'https://new-resource.example.test/mcp']);
    expect(fn () => app(McpOAuthPolicy::class)->assertActive())->toThrow(McpOAuthException::class);
    $lifecycle = app(McpOAuthPolicyLifecycle::class);
    $lifecycle->quiesce();
    $lifecycle->publishProfiles();
    expect(fn () => $lifecycle->activate())->toThrow(LogicException::class);
    $lifecycle->retireAuthority();
    $lifecycle->activate();
    config(['mcp.formy.resource_url' => 'https://formy-mcp.example.test/mcp']);
    expect(fn () => app(McpOAuthPolicy::class)->assertActive())->toThrow(McpOAuthException::class);
    $lifecycle->quiesce();
    $lifecycle->publishProfiles();
    $lifecycle->activate();
    McpOAuth::resource($tokens['access_token'])->assertUnauthorized();
    expect(McpConnection::query()->firstOrFail()->revoked_at)->not->toBeNull();
});

it('throws and rolls back a vetoed policy transition rather than reporting an active or quiesced state', function () {
    $before = McpOAuthPolicyState::query()->firstOrFail()->getAttributes();
    McpOAuthPolicyState::saving(static fn (): bool => false);
    expect(fn () => app(McpOAuthPolicyLifecycle::class)->quiesce())->toThrow(LogicException::class, 'did not persist');
    expect(McpOAuthPolicyState::query()->firstOrFail()->getAttributes())->toBe($before);
    expect(app(McpOAuthPolicy::class)->assertActive())->toBe($before['revision']);
});
