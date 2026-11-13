<?php

use App\Models\Mcp\McpAccessToken;
use App\Models\Mcp\McpRefreshFamily;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpOperations;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    McpOperations::configure(durable: true);
    McpOperations::schema();
});

it('accepts an expired or rotated original credential only as family-revocation proof', function (string $credential, bool $removeSource) {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    McpOAuth::refresh($fixture['client'], $fixture['tokens']['refresh_token'])->assertOk();
    if ($removeSource) {
        McpAccessToken::whereKey($fixture['context']->tokenId)->delete();
    }
    $this->travel(301)->seconds();
    McpOAuth::formPost('/mcp/oauth/revoke', [
        'client_id' => $fixture['client']['client_id'], 'token' => $fixture['tokens'][$credential],
    ])->assertOk();
    expect(McpRefreshFamily::findOrFail($fixture['context']->familyId)->revoked_at)->not->toBeNull()
        ->and($operation->fresh()->executionGrant->revoked_at)->not->toBeNull();
    McpOAuth::resource($fixture['tokens']['access_token'])->assertUnauthorized();
})->with([
    ['access_token', false], ['access_token', true],
    ['refresh_token', false], ['refresh_token', true],
]);

it('does not revoke a family for forged signatures or another client even with a real operation grant', function (bool $wrongClient) {
    $fixture = McpOperations::fixture();
    $operation = McpOperations::approvedDurable($fixture);
    $client = $wrongClient ? McpOAuth::client() : $fixture['client'];
    $token = $fixture['tokens']['access_token'];
    if (!$wrongClient) {
        [$header, $body, $signature] = explode('.', $token);
        $claims = json_decode(base64_decode(strtr($body, '-_', '+/')), true, 32, JSON_THROW_ON_ERROR);
        $claims['jti'] = str_repeat('0', 80);
        $body = rtrim(strtr(base64_encode(json_encode($claims, JSON_THROW_ON_ERROR)), '+/', '-_'), '=');
        $token = $header.'.'.$body.'.'.$signature;
    }
    McpOAuth::formPost('/mcp/oauth/revoke', ['client_id' => $client['client_id'], 'token' => $token])->assertOk();
    expect(McpRefreshFamily::findOrFail($fixture['context']->familyId)->revoked_at)->toBeNull()
        ->and($operation->fresh()->executionGrant->revoked_at)->toBeNull();
})->with([false, true]);
