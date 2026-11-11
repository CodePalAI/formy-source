<?php

use App\Models\User;
use App\Service\Mcp\Auth\McpAuthorizationTarget;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpGrantAuthorizer;
use App\Service\Mcp\Auth\McpGrantSet;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Auth\McpOperationPolicy;
use App\Service\Mcp\Auth\McpPolicyContext;
use App\Service\Mcp\Contracts\OperationContract;
use Tests\Helpers\McpOAuth;

beforeEach(fn () => McpOAuth::configure());

it('exposes the validated live scope ceiling through a narrow immutable policy view', function () {
    [, $browser] = McpOAuth::login();
    $tokens = McpOAuth::tokens(McpOAuth::client(), $browser);
    $context = McpOAuth::context($tokens['access_token']);
    $fingerprint = $context->authorityFingerprint();
    $scopes = $context->scopeCeiling();
    $scopes[] = 'account.delete';

    expect($context)->toBeInstanceOf(McpPolicyContext::class)
        ->and($context->scopeCeiling())->toBe($context->tokenScopes)
        ->not->toContain('account.delete')
        ->and($context->authorityFingerprint())->toBe($fingerprint);
});

it('allows policies to widen contravariantly without widening live authorizer admission', function () {
    [, $browser] = McpOAuth::login();
    $tokens = McpOAuth::tokens(McpOAuth::client(), $browser);
    app(McpOperationPolicies::class)->register('account.profile.read', new class () implements McpOperationPolicy {
        public function authorize(McpPolicyContext $credential, OperationContract $operation, array $arguments): McpOperationAuthorization
        {
            expect($credential->scopeCeiling())->toContain('account.read');

            return new McpOperationAuthorization([McpAuthorizationTarget::account()]);
        }
    });
    expect(app(McpGrantAuthorizer::class)->authorizeDirect(McpOAuth::context($tokens['access_token']), 'account.profile.read', []))
        ->toBeInstanceOf(McpOperationAuthorization::class);
    $parameter = (new ReflectionMethod(McpGrantAuthorizer::class, 'authorize'))->getParameters()[0];
    expect($parameter->getType()->getName())->toBe(McpCredentialContext::class);
});

it('does not admit a policy-only view to any live credential authorization entry', function () {
    $view = new class () implements McpPolicyContext {
        public function actor(): User
        {
            return new User();
        }

        public function identifiers(): array
        {
            return [];
        }

        public function grants(): McpGrantSet
        {
            throw new LogicException('A policy view has no credential authority.');
        }

        public function scopeCeiling(): array
        {
            return [];
        }

        public function authorityFingerprint(): string
        {
            return str_repeat('0', 64);
        }
    };
    $authorizer = app(McpGrantAuthorizer::class);
    expect(fn () => $authorizer->authorize($view, 'account.profile.read', []))->toThrow(TypeError::class)
        ->and(fn () => $authorizer->authorizeDirect($view, 'account.profile.read', []))->toThrow(TypeError::class)
        ->and(fn () => $authorizer->executeDirect($view, 'account.profile.read', [], fn () => null))->toThrow(TypeError::class);
});
