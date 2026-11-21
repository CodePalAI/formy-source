<?php

use App\Service\Mcp\Http\McpRequestScope;
use Illuminate\Container\Container;
use Illuminate\Http\Request;

it('classifies reserved MCP paths without using request values', function (string $path, string $endpoint) {
    $request = Request::create('https://formy.example'.$path.'?access_token=private');

    expect(McpRequestScope::endpoint($request))->toBe($endpoint)
        ->and(McpRequestScope::endpointForUrl($request->fullUrl()))->toBe($endpoint);
})->with([
    ['/mcp', 'resource'],
    ['/api/mcp/', 'resource'],
    ['/api/%6dcp', 'resource'],
    ['/ignored/../mcp', 'resource'],
    ['/ignored//../mcp/.', 'resource'],
    ['/api/./mcp/oauth/token', 'oauth'],
    ['/ignored/%2e%2e/api/mcp/connections/private', 'connections'],
    ['/ignored/../.well-known/oauth-protected-resource', 'metadata'],
    ['/mcp/../forms', 'control'],
    ['/api//mcp', 'resource'],
    ['/%2fmcp', 'resource'],
    ['/mcp//oauth/token', 'control'],
    ['/mcp/oauth/token', 'oauth'],
    ['/mcp/consent-requests/private/bind', 'consent'],
    ['/api/mcp/connections/private', 'connections'],
    ['/mcp/unknown/private', 'control'],
    ['/mcp/artifacts/private/content', 'control'],
    ['/api/mcp/artifacts', 'control'],
    ['/.well-known/oauth-authorization-server', 'metadata'],
    ['/.well-known/oauth-protected-resource/api/mcp', 'metadata'],
    ['/api/.well-known/oauth-authorization-server/mcp', 'metadata'],
]);

it('identifies artifact aliases without changing the existing private logging scope', function (string $path) {
    $request = Request::create($path);

    expect(McpRequestScope::isArtifact($request))->toBeTrue()
        ->and(McpRequestScope::endpoint($request))->not->toBeNull();
})->with([
    '/mcp/artifacts',
    '/mcp/artifacts/private/content',
    '/api/mcp/artifacts/private/content',
    '/api/%6dcp/%61rtifacts/private/content',
    '/ignored/../mcp/artifacts/private/content',
    '/mcp//artifacts/private/content',
    '/mcp/oauth/../artifacts/private/content',
    '/mcp/artifacts/../connections/private',
    '/mcp/ARTIFACTS/private/content',
]);

it('does not widen artifact-only handling to other private or public endpoints', function (string $path) {
    expect(McpRequestScope::isArtifact(Request::create($path)))->toBeFalse();
})->with([
    '/mcp',
    '/mcp/artifacts-other',
    '/mcp/connections/private',
    '/mcp/consent-requests/private/bind',
    '/mcp/approvals/private/decision',
    '/mcp/oauth/token',
    '/open/forms/private/artifacts',
]);

it('leaves unrelated paths outside the MCP boundary', function (string $path) {
    expect(McpRequestScope::endpoint(Request::create($path)))->toBeNull()
        ->and(McpRequestScope::endpointForUrl('https://formy.example'.$path))->toBeNull();
})->with([
    '/mcp-other',
    '/api/mcp-example',
    '/open/forms/1',
    '/ignored/../forms',
    '/oauth/google/callback',
    '/.well-known/oauth-authorization-server-other',
    '/api/.well-known/openid-configuration',
]);

it('creates one opaque error reference per request without trusting supplied identifiers', function () {
    $first = Request::create('/mcp?error_reference=private', 'POST', ['error_reference' => 'private']);
    $first->headers->set('X-Request-Id', 'private');
    $second = Request::create('/mcp');

    $reference = McpRequestScope::errorReference($first);

    expect($reference)->toMatch('/^[0-9a-f-]{36}$/D')
        ->not->toContain('private')
        ->toBe(McpRequestScope::errorReference($first))
        ->not->toBe(McpRequestScope::errorReference($second));
});

it('does not retain a previous request scope in long lived processes', function () {
    $container = Container::getInstance();
    $hadRequest = $container->bound('request');
    $previousRequest = $hadRequest ? $container->make('request') : null;

    try {
        $container->instance('request', Request::create('/mcp/oauth/token'));
        expect(McpRequestScope::currentEndpoint())->toBe('oauth');

        $container->instance('request', Request::create('/open/forms'));
        expect(McpRequestScope::currentEndpoint())->toBeNull();

        $container->forgetInstance('request');
        expect(McpRequestScope::currentEndpoint())->toBeNull();
    } finally {
        if ($hadRequest) {
            $container->instance('request', $previousRequest);
        }
    }
});
