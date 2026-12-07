<?php

use App\Service\Mcp\Http\McpRequestBudget;
use Illuminate\Http\Request;
use Symfony\Component\HttpKernel\Exception\HttpException;

it('treats empty CGI length as absent without changing the request', function (string $method, ?string $length) {
    $request = Request::create('/.well-known/oauth-protected-resource/mcp', $method, server: [
        'CONTENT_LENGTH' => $length,
    ], content: '');
    $server = $request->server->all();
    $headers = $request->headers->all();
    expect($request->headers->get('Content-Length'))->toBeNull();

    (new McpRequestBudget)->validate($request, 32, 32);

    expect($request->server->all())->toBe($server)
        ->and($request->headers->all())->toBe($headers)
        ->and($request->getContent())->toBe('');
})->with(['GET', 'HEAD', 'POST'])->with([null, '']);

it('does not normalize an explicitly empty or malformed HeaderBag length', function (string $length) {
    $request = Request::create('/mcp/oauth/token', 'POST', server: ['CONTENT_LENGTH' => ''], content: '');
    $request->headers->set('Content-Length', $length);

    expect(fn () => (new McpRequestBudget)->validate($request, 32, 32))
        ->toThrow(HttpException::class, 'Invalid content length.')
        ->and($request->headers->get('Content-Length'))->toBe($length)
        ->and($request->server->get('CONTENT_LENGTH'))->toBe('');
})->with(['', ' ', "\t", 'private', '-1', '1.0', '1, 1']);

it('preserves raw bytes when CGI length is absent rather than assuming zero', function (?string $length) {
    $body = '{"empty":"","space":"  exact  ","value":"caf'."\u{00e9}".'"}';
    $request = Request::create('/mcp/oauth/register', 'POST', server: [
        'CONTENT_TYPE' => 'application/json', 'CONTENT_LENGTH' => $length,
    ], content: $body);
    $server = $request->server->all();
    $headers = $request->headers->all();

    (new McpRequestBudget)->validate($request, strlen($body), 4);

    expect($request->getContent())->toBe($body)
        ->and($request->server->all())->toBe($server)
        ->and($request->headers->all())->toBe($headers);
})->with([null, '']);

it('validates explicit zero nonzero and multibyte byte lengths independently', function (string $body, string|int $header, string|int $cgi) {
    $request = Request::create('/mcp/oauth/token', 'POST', server: ['CONTENT_LENGTH' => $cgi], content: $body);
    $request->headers->set('Content-Length', $header);
    $headers = $request->headers->all();

    (new McpRequestBudget)->validate($request, 32, 32);

    expect($request->getContent())->toBe($body)
        ->and($request->headers->all())->toBe($headers)
        ->and($request->server->get('CONTENT_LENGTH'))->toBe($cgi);
})->with([
    'empty CGI and explicit zero' => ['', '0', ''],
    'integer zero' => ['', 0, 0],
    'decimal zero' => ['', '000', '0'],
    'empty CGI and explicit bytes' => ['abc', '3', ''],
    'equivalent decimal values' => ['abc', 3, '003'],
    'multibyte empty CGI' => ["caf\u{00e9}", '5', ''],
    'multibyte declared CGI' => ["caf\u{00e9}", '5', 5],
]);

it('keeps body depth query encoding and method checks with absent CGI length', function (?string $length, string $case, int $status, string $message) {
    $body = $case === 'body' ? str_repeat('x', 33) : ($case === 'depth' ? '{"a":{"b":{"c":null}}}' : '');
    $request = Request::create('/mcp/oauth/register', 'POST', server: [
        'CONTENT_TYPE' => 'application/json', 'CONTENT_LENGTH' => $length,
    ], content: $body);
    if ($case === 'query') {
        $request->server->set('QUERY_STRING', 'q='.str_repeat('x', 31));
    } elseif ($case === 'encoding') {
        $request->headers->set('Content-Encoding', 'gzip');
    } elseif ($case === 'method') {
        $request->headers->set('X-HTTP-Method-Override', 'DELETE');
    }

    try {
        (new McpRequestBudget)->validate($request, 32, 2);
        test()->fail('The independent request boundary was bypassed.');
    } catch (HttpException $exception) {
        expect($exception->getStatusCode())->toBe($status)
            ->and($exception->getMessage())->toBe($message);
    }
})->with([null, ''])->with([
    ['body', 413, 'Request body is too large.'],
    ['depth', 400, 'Invalid or excessively nested JSON.'],
    ['query', 413, 'Request query is too large.'],
    ['encoding', 415, 'Unsupported content encoding.'],
    ['method', 400, 'HTTP method overrides are not supported.'],
]);

it('keeps exact equality and CL plus TE denial with empty CGI metadata', function (string $case) {
    $request = Request::create('/mcp/oauth/token', 'POST', server: ['CONTENT_LENGTH' => ''], content: "caf\u{00e9}");
    $request->headers->set('Content-Length', $case === 'multibyte mismatch' ? '4' : ($case === 'zero mismatch' ? '0' : '5'));
    if ($case === 'ambiguous') {
        $request->headers->set('Transfer-Encoding', 'chunked');
    }
    $message = $case === 'ambiguous' ? 'Ambiguous body framing.' : 'Content length does not match the body.';

    expect(fn () => (new McpRequestBudget)->validate($request, 32, 32))->toThrow(HttpException::class, $message);
})->with(['multibyte mismatch', 'zero mismatch', 'ambiguous']);

it('preserves the exact raw body and form credentials within the budget', function () {
    $body = 'code_verifier=+exact+value+&state=';
    $request = Request::create('/mcp/oauth/token', 'POST', [], [], [], [
        'CONTENT_TYPE' => 'application/x-www-form-urlencoded',
        'CONTENT_LENGTH' => strlen($body),
    ], $body);

    (new McpRequestBudget)->validate($request, strlen($body), 32);

    expect($request->getContent())->toBe($body);
});

it('bounds body bytes independently of declared size', function () {
    $request = Request::create('/mcp/oauth/register', 'POST', [], [], [], [], str_repeat('x', 33));

    try {
        (new McpRequestBudget)->validate($request, 32, 32);
        test()->fail('An oversized body was accepted.');
    } catch (HttpException $exception) {
        expect($exception->getStatusCode())->toBe(413);
    }
});

it('rejects malformed or oversized content lengths before reading content', function (mixed $length, int $status) {
    $request = new class extends Request
    {
        public function getContent(bool $asResource = false)
        {
            throw new LogicException('The body must not be read.');
        }
    };
    $request->server->set('CONTENT_LENGTH', $length);

    try {
        (new McpRequestBudget)->validate($request, 32, 32);
        test()->fail('An invalid content length was accepted.');
    } catch (HttpException $exception) {
        expect($exception->getStatusCode())->toBe($status);
    }
})->with([
    ['private', 400],
    ['-1', 400],
    ['1.5', 400],
    [' 1', 400],
    ['1, 1', 400],
    ['33', 413],
    ['999999999999999999999999999999999', 413],
    ["\t", 400],
    [false, 400],
    [true, 400],
    [1.0, 400],
    [[], 400],
    [[1], 400],
    [-1, 400],
]);

it('rejects conflicting or mismatched body lengths and framing', function (string $case) {
    $request = Request::create('/mcp/oauth/token', 'POST', [], [], [], [], 'abc');
    $request->headers->set('Content-Length', '3');
    if ($case === 'conflicting') {
        $request->server->set('CONTENT_LENGTH', '4');
    } elseif ($case === 'mismatched') {
        $request->headers->set('Content-Length', '2');
    } else {
        $request->headers->set('Transfer-Encoding', 'chunked');
    }

    expect(fn () => (new McpRequestBudget)->validate($request, 32, 32))->toThrow(HttpException::class);
})->with(['conflicting', 'mismatched', 'ambiguous']);

it('rejects query overflow using the raw query rather than normalized parameters', function () {
    $request = Request::create('/mcp/oauth/authorize?x='.str_repeat('a', 31));

    try {
        (new McpRequestBudget)->validate($request, 32, 32);
        test()->fail('An oversized query was accepted.');
    } catch (HttpException $exception) {
        expect($exception->getStatusCode())->toBe(413);
    }
});

it('does not normalize JSON values or shapes while checking depth', function () {
    $body = '{"empty":"","space":"  value  ","object":{},"list":[],"null":null}';
    $request = Request::create('/mcp/consent-requests/1/decision', 'POST', [], [], [], ['CONTENT_TYPE' => 'application/json'], $body);

    (new McpRequestBudget)->validate($request, 128, 4);

    expect($request->getContent())->toBe($body);
});

it('rejects invalid UTF-8 malformed JSON and excessive nesting', function (string $body) {
    $request = Request::create('/mcp/oauth/register', 'POST', [], [], [], ['CONTENT_TYPE' => 'application/json'], $body);

    expect(fn () => (new McpRequestBudget)->validate($request, 128, 4))->toThrow(HttpException::class);
})->with(['{"broken":', "{\"value\":\"\xB1\"}", '{"a":{"b":{"c":{"d":{}}}}}']);

it('rejects content encodings not implemented by the boundary', function () {
    $request = Request::create('/mcp/oauth/register', 'POST');
    $request->headers->set('Content-Encoding', 'gzip');

    try {
        (new McpRequestBudget)->validate($request, 32, 32);
        test()->fail('An encoded body was accepted.');
    } catch (HttpException $exception) {
        expect($exception->getStatusCode())->toBe(415);
    }
});

it('rejects HTTP method override rather than retargeting a sensitive request', function () {
    $request = Request::create('/mcp/connections/1', 'POST');
    $request->headers->set('X-HTTP-Method-Override', 'DELETE');

    expect(fn () => (new McpRequestBudget)->validate($request, 32, 32))->toThrow(HttpException::class);
});

it('fails explicitly on invalid configured limits', function (int $bytes, int $depth) {
    expect(fn () => (new McpRequestBudget)->validate(Request::create('/mcp/oauth/token'), $bytes, $depth))
        ->toThrow(InvalidArgumentException::class);
})->with([[0, 32], [1048577, 32], [32, 1], [32, 129]]);
