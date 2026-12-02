<?php

use App\Models\Mcp\McpAccessToken;
use App\Models\Mcp\McpConsent;
use App\Models\Mcp\McpRefreshFamily;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpOAuthConfig;
use App\Service\Mcp\Auth\McpOAuthException;
use Carbon\CarbonImmutable;
use Tests\Helpers\McpOAuth;

beforeEach(fn () => McpOAuth::configure());

it('ends live authority at the exact access family idle or consent cutoff', function (string $boundary) {
    [, $browser] = McpOAuth::login();
    $tokens = McpOAuth::tokens(McpOAuth::client(), $browser);
    $context = McpOAuth::context($tokens['access_token']);
    $deadline = CarbonImmutable::now()->addSeconds(10)->startOfSecond();
    match ($boundary) {
        'access' => McpAccessToken::whereKey($context->tokenId)->update(['expires_at' => $deadline]),
        'family' => McpRefreshFamily::whereKey($context->familyId)->update(['expires_at' => $deadline]),
        'idle' => McpRefreshFamily::whereKey($context->familyId)->update([
            'last_used_at' => $deadline->subSeconds(app(McpOAuthConfig::class)->seconds('refresh_idle_seconds')),
        ]),
        'consent' => McpConsent::whereKey($context->identifiers()['consent_id'])->update(['expires_at' => $deadline]),
    };
    $this->travelTo($deadline->subSecond());
    expect(app(McpCredentialValidator::class)->revalidate($context)->identifiers())->toBe($context->identifiers());

    $this->travelTo($deadline);
    expect(fn () => app(McpCredentialValidator::class)->revalidate($context))
        ->toThrow(McpOAuthException::class, 'invalid_token');
})->with(['access', 'family', 'idle', 'consent']);
