<?php

use App\Service\Mcp\Transport\McpCatalogCursor;
use App\Service\Mcp\Transport\McpProtocolException;
use App\Service\Mcp\Transport\McpRequestValidator;
use App\Service\Mcp\Transport\McpTransportLimits;
use App\Service\Mcp\Transport\McpTransportPolicy;
use Illuminate\Http\Request;

it('classifies malformed Content-Length as invalid before JSON decoding when reached directly', function (string $value) {
    $limits = new McpTransportLimits();
    $validator = new McpRequestValidator(new McpTransportPolicy(), $limits, new McpCatalogCursor($limits));
    $request = Request::create('/__tests/mcp-guarded', 'POST', server: [
        'CONTENT_TYPE' => 'application/json',
        'CONTENT_LENGTH' => $value,
        'HTTP_ACCEPT' => 'application/json, text/event-stream',
    ], content: '{}');

    expect(fn () => $validator->validate($request))->toThrow(function (McpProtocolException $exception) {
        expect($exception->httpStatus)->toBe(400)
            ->and($exception->rpcCode)->toBe(-32600)
            ->and($exception->getMessage())->toBe('Invalid Content-Length.');
    });
})->with(['not-a-number', '-1', '1.5']);
