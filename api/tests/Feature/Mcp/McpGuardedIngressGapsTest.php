<?php

use App\Service\Mcp\Transport\McpRequestContext;
use App\Service\Mcp\Transport\McpTransportLimits;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Request as SymfonyRequest;
use Tests\TestHelpers\GuardedMcpRequests;

uses(GuardedMcpRequests::class);

beforeEach(function () {
    $this->registerGuardedMcpFixture();
    $this->actingAsUser();
});

// These are observed integration gaps, not positive transport conformance.
it('observes that global post-size rejection can precede MCP error and cache shaping', function () {
    $response = $this->guardedRawRequest($this->guardedMessage(), ['CONTENT_LENGTH' => 'not-a-number']);
    $response->assertStatus(413)->assertJsonMissingPath('jsonrpc');
    expect($response->headers->get('Cache-Control'))->not->toContain('no-store')
        ->and(request()->attributes->has(McpRequestContext::ATTRIBUTE))->toBeFalse()
        ->and($this->guardedDispatchCount())->toBe(0);
});

it('observes already-decoded JSON before the route-local raw byte cap', function () {
    $body = $this->guardedMessage();
    app()->instance(McpTransportLimits::class, new McpTransportLimits(maxBodyBytes: strlen($body) - 1));
    $this->guardedRawRequest($body)->assertStatus(413);
    $alreadyDecoded = (new ReflectionProperty(Request::class, 'json'))->getValue(request());

    expect($alreadyDecoded)->not->toBeNull()
        ->and($alreadyDecoded->get('method'))->toBe('ping')
        ->and($this->guardedDispatchCount())->toBe(0);
});

it('observes JSON allocation during Laravel request construction before any Kernel middleware', function () {
    $base = SymfonyRequest::create('/__tests/mcp-guarded', 'POST', server: [
        'CONTENT_TYPE' => 'application/json',
    ], content: $this->guardedMessage());
    $request = Request::createFromBase($base);
    $alreadyDecoded = (new ReflectionProperty(Request::class, 'json'))->getValue($request);

    expect($alreadyDecoded)->not->toBeNull()
        ->and($alreadyDecoded->get('method'))->toBe('ping')
        ->and($request->attributes->has(McpRequestContext::ATTRIBUTE))->toBeFalse();
});
