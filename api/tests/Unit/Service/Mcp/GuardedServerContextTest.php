<?php

use App\Service\Mcp\Transport\McpRequestContext;
use App\Service\Mcp\Transport\McpTransportLimits;
use App\Service\Mcp\Transport\McpTransportPolicy;
use Illuminate\Http\Request;
use Laravel\Mcp\Server\Contracts\Transport;
use Tests\Mcp\Fixtures\GuardedProtocolServer;

it('requires a validated context rather than permitting direct SDK-only server construction', function () {
    expect(fn () => new GuardedProtocolServer(
        Mockery::mock(Transport::class),
        Request::create('/__tests/mcp-guarded', 'POST'),
        new McpTransportPolicy(),
        new McpTransportLimits(),
    ))->toThrow(LogicException::class, 'validated HTTP transport boundary');
});

it('refuses to dispatch bytes different from those validated by the HTTP middleware', function () {
    $body = '{"jsonrpc":"2.0","id":1,"method":"ping"}';
    $request = Request::create('/__tests/mcp-guarded', 'POST');
    $request->attributes->set(McpRequestContext::ATTRIBUTE, new McpRequestContext(
        '2025-11-25',
        false,
        'ping',
        1,
        hash('sha256', $body)
    ));
    $transport = Mockery::mock(Transport::class);
    $transport->shouldNotReceive('send');
    $server = new GuardedProtocolServer($transport, $request, new McpTransportPolicy(), new McpTransportLimits());

    expect(fn () => $server->handle($body . ' '))->toThrow(LogicException::class, 'changed after transport validation');
});
