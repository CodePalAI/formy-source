<?php

use App\Http\Middleware\AcceptsJsonMiddleware;
use App\Service\Mcp\Http\McpArtifactHttpException;
use App\Service\Mcp\Http\McpArtifactRequest;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

function artifactRequest(array $server = [], string $body = '', string $method = 'GET', string $suffix = ''): Request
{
    return Request::create('/mcp/artifacts/00000000-0000-4000-8000-000000000001/content'.$suffix, $method, server: [
        'HTTP_ACCEPT' => 'application/json',
        ...$server,
    ], content: $body);
}

function assertArtifactHttpFailure(Closure $action, int $status): void
{
    try {
        $action();
        test()->fail('The artifact request was unexpectedly accepted.');
    } catch (McpArtifactHttpException $failure) {
        expect($failure->getStatusCode())->toBe($status);
    }
}

it('captures the actual request before normalization and admits only the original Accept semantics', function () {
    $request = artifactRequest(['HTTP_ACCEPT' => 'text/csv;q=0, */*;q=1']);
    $capture = McpArtifactRequest::capture($request);
    (new AcceptsJsonMiddleware())->handle($request, fn () => new Response());

    $capture->assertCurrent($request);
    expect($request->header('Accept'))->toBe('application/json')
        ->and($capture->accepts('text/csv; charset=UTF-8'))->toBeFalse()
        ->and($capture->accepts('application/json; charset=UTF-8'))->toBeTrue();
});

it('binds a capture to the exact original request rather than a copied attribute or equal-looking request', function (string $case) {
    $request = artifactRequest();
    $capture = McpArtifactRequest::capture($request);
    $other = $case === 'clone' ? clone $request : artifactRequest();

    assertArtifactHttpFailure(fn () => $capture->assertCurrent($other), 503);
})->with(['clone', 'new']);

it('cannot create a capture from normalized or previously rewritten headers', function (string $case) {
    $request = artifactRequest(['HTTP_ACCEPT' => 'text/csv']);
    if ($case === 'middleware') {
        (new AcceptsJsonMiddleware())->handle($request, fn () => new Response());
    } else {
        $request->headers->set('Accept', 'application/json');
    }

    assertArtifactHttpFailure(fn () => McpArtifactRequest::capture($request), 503);
})->with(['middleware', 'rewritten-header']);

it('rejects header or target changes after capture even if both Laravel and server input are changed', function (string $case) {
    $request = artifactRequest(['HTTP_AUTHORIZATION' => 'synthetic-original']);
    $capture = McpArtifactRequest::capture($request);
    match ($case) {
        'header' => $request->headers->set('Authorization', 'synthetic-changed'),
        'server' => $request->server->set('HTTP_AUTHORIZATION', 'synthetic-changed'),
        'both' => (function () use ($request) {
            $request->headers->set('Authorization', 'synthetic-changed');
            $request->server->set('HTTP_AUTHORIZATION', 'synthetic-changed');
        })(),
        'uri' => $request->server->set('REQUEST_URI', '/mcp/artifacts/00000000-0000-4000-8000-000000000002/content'),
        'method' => $request->server->set('REQUEST_METHOD', 'HEAD'),
        'query' => $request->server->set('QUERY_STRING', 'x=1'),
    };

    assertArtifactHttpFailure(fn () => $capture->assertCurrent($request), 503);
})->with(['header', 'server', 'both', 'uri', 'method', 'query']);

it('does not trust a forged original Accept attribute or an undocumented normalization', function (string $case) {
    $request = artifactRequest(['HTTP_ACCEPT' => 'text/csv']);
    $capture = McpArtifactRequest::capture($request);
    (new AcceptsJsonMiddleware())->handle($request, fn () => new Response());
    if ($case === 'attribute') {
        $request->attributes->set(AcceptsJsonMiddleware::ORIGINAL_ACCEPT_ATTRIBUTE, 'application/json');
    } else {
        $request->headers->set('Accept', '*/*');
    }

    assertArtifactHttpFailure(fn () => $capture->assertCurrent($request), 503);
})->with(['attribute', 'header']);

it('accepts an absent Accept header without treating a present empty value as a wildcard', function () {
    $request = artifactRequest();
    $request->server->remove('HTTP_ACCEPT');
    $request->headers->remove('Accept');
    $capture = McpArtifactRequest::capture($request);
    (new AcceptsJsonMiddleware())->handle($request, fn () => new Response());
    $capture->assertCurrent($request);

    expect($capture->accepts('text/csv; charset=UTF-8'))->toBeTrue()
        ->and($capture->accepts('application/json; charset=UTF-8'))->toBeTrue();
    assertArtifactHttpFailure(fn () => McpArtifactRequest::capture(artifactRequest(['HTTP_ACCEPT' => ''])), 400);
});

it('uses bounded maintained media matching with specificity and parameters', function (string $accept, bool $csv, bool $json) {
    $capture = McpArtifactRequest::capture(artifactRequest(['HTTP_ACCEPT' => $accept]));

    expect($capture->accepts('text/csv; charset=UTF-8'))->toBe($csv)
        ->and($capture->accepts('application/json; charset=UTF-8'))->toBe($json);
})->with([
    ['*/*', true, true],
    ['text/*', true, false],
    ['application/json, text/event-stream', false, true],
    ['text/csv;q=0, */*;q=1', false, true],
    ['text/*;q=0, */*;q=1', false, true],
    ['application/json;q=0.001', false, true],
    ['TEXT/CSV;CHARSET="UTF-8";q=0.8', true, false],
    ['text/csv;charset=iso-8859-1', false, false],
    ['text/csv;charset=UTF-8;q=0, text/csv;q=1', false, false],
    ['application/json;profile="https://example.test/a,b;c"', false, false],
    ['text/csv;q=0., application/json;q=1.000', false, true],
    ['text/csv;Q=0.5', true, false],
]);

it('rejects malformed, ambiguous or out-of-bounds Accept rather than silently coercing it', function (string $accept, int $status) {
    assertArtifactHttpFailure(fn () => McpArtifactRequest::capture(artifactRequest(['HTTP_ACCEPT' => $accept])), $status);
})->with([
    ['*', 400],
    ['*/json', 400],
    ['text/csv,', 400],
    [',text/csv', 400],
    ['text/csv;q=2', 400],
    ['text/csv;q=-1', 400],
    ['text/csv;q=.5', 400],
    ['text/csv;q=nan', 400],
    ['text/csv;q=0.0001', 400],
    ['text/csv;q=1.001', 400],
    ['text/csv;q=0;q=1', 400],
    ['text/csv;q=0;Q=1', 400],
    ['text/csv;q=0, text/csv;q=1', 400],
    ['text/csv;charset=UTF-8;q=0, text/csv;charset=utf-8;q=1', 400],
    ['text/csv;charset=utf-8;charset=utf-8', 400],
    ['text/csv;charset="UTF-8', 400],
    ["text/csv\n", 400],
    [str_repeat(' ', McpArtifactRequest::MAX_ACCEPT_BYTES).'*/*', 431],
    [implode(',', array_map(fn ($n) => 'application/x-'.$n, range(1, 17))), 431],
]);

it('accepts exactly the configured media-range count and Accept byte ceiling', function () {
    $ranges = implode(',', array_map(fn ($n) => 'application/x-'.$n, range(1, 15))).',text/csv';
    $value = str_pad($ranges, McpArtifactRequest::MAX_ACCEPT_BYTES, ' ');
    $capture = McpArtifactRequest::capture(artifactRequest(['HTTP_ACCEPT' => $value]));

    expect($capture->accepts('text/csv; charset=UTF-8'))->toBeTrue();
});

it('rejects HEAD and other methods before reading any body or reaching an artifact', function (string $method) {
    $base = artifactRequest(method: $method);
    $request = new class (server: $base->server->all()) extends Request {
        public function getContent(bool $asResource = false)
        {
            throw new LogicException('A rejected method must not read a body.');
        }
    };

    assertArtifactHttpFailure(fn () => McpArtifactRequest::capture($request), 405);
})->with(['HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);

it('rejects ranges, conditions and method overrides before reading a body', function (string $header) {
    $base = artifactRequest([$header => 'synthetic']);
    $request = new class (server: $base->server->all()) extends Request {
        public function getContent(bool $asResource = false)
        {
            throw new LogicException('A forbidden request must not read a body.');
        }
    };

    assertArtifactHttpFailure(fn () => McpArtifactRequest::capture($request), 400);
})->with([
    'HTTP_RANGE', 'HTTP_IF_RANGE', 'HTTP_IF_MATCH', 'HTTP_IF_NONE_MATCH',
    'HTTP_IF_MODIFIED_SINCE', 'HTTP_IF_UNMODIFIED_SINCE', 'HTTP_TRANSFER_ENCODING', 'HTTP_X_HTTP_METHOD_OVERRIDE',
]);

it('admits only absent or exact zero lengths and rejects encoded or nonempty bodies', function (array $server, string $body, int $status) {
    assertArtifactHttpFailure(fn () => McpArtifactRequest::capture(artifactRequest($server, $body)), $status);
})->with([
    [['CONTENT_LENGTH' => '1'], 'x', 413],
    [['CONTENT_LENGTH' => '0'], 'x', 413],
    [[], 'x', 413],
    [['CONTENT_LENGTH' => '00'], '', 400],
    [['CONTENT_LENGTH' => '-1'], '', 400],
    [['CONTENT_LENGTH' => '0, 0'], '', 400],
    [['CONTENT_LENGTH' => ' 0'], '', 400],
    [['CONTENT_LENGTH' => ['0', '0']], '', 400],
    [['HTTP_CONTENT_ENCODING' => 'gzip'], '', 415],
    [['HTTP_ACCEPT' => ['text/csv', 'application/json']], '', 400],
]);

it('rejects duplicated Laravel authorization headers rather than synthesizing original transport input', function () {
    $request = artifactRequest(['HTTP_AUTHORIZATION' => 'synthetic']);
    $request->headers->set('Authorization', ['synthetic', 'duplicate']);

    assertArtifactHttpFailure(fn () => McpArtifactRequest::capture($request), 503);
});

it('reads at most one input byte for zero-body admission', function () {
    $stream = fopen('php://temp', 'r+');
    fwrite($stream, 'xy');
    rewind($stream);
    $base = artifactRequest();
    $request = new class (server: $base->server->all(), content: $stream) extends Request {
        public function getContent(bool $asResource = false)
        {
            if (! $asResource) {
                throw new LogicException('An unbounded string read was attempted.');
            }

            return parent::getContent($asResource);
        }
    };
    try {
        assertArtifactHttpFailure(fn () => McpArtifactRequest::capture($request), 413);
        expect(ftell($stream))->toBe(1);
    } finally {
        fclose($stream);
    }
});

it('rejects raw queries even if their normalized values have been discarded', function (string $suffix) {
    $request = artifactRequest(suffix: $suffix);
    $request->server->set('REQUEST_URI', '/mcp/artifacts/00000000-0000-4000-8000-000000000001/content'.$suffix);
    $request->query->replace([]);

    assertArtifactHttpFailure(fn () => McpArtifactRequest::capture($request), 400);
})->with(['?x=1', '?', '?access_token=synthetic']);

it('enforces header field and aggregate byte limits plus occurrence count', function (string $case) {
    $server = match ($case) {
        'field' => ['HTTP_X_TEST' => str_repeat('x', 4097)],
        'aggregate' => array_fill_keys(array_map(fn ($n) => 'HTTP_X_'.$n, range(1, 5)), str_repeat('x', 4000)),
        'count' => array_fill_keys(array_map(fn ($n) => 'HTTP_X_'.$n, range(1, 65)), ''),
        'controls' => ['HTTP_X_TEST' => "synthetic\x00private"],
    };

    assertArtifactHttpFailure(fn () => McpArtifactRequest::capture(artifactRequest($server)), $case === 'controls' ? 400 : 431);
})->with(['field', 'aggregate', 'count', 'controls']);

it('enforces original application header ceilings without counting the later JSON rewrite', function (bool $hasAccept) {
    $request = artifactRequest(['HTTP_ACCEPT' => '*/*']);
    if (! $hasAccept) {
        $request->server->remove('HTTP_ACCEPT');
        $request->headers->remove('Accept');
    }
    $originalCount = count($request->headers->all());
    for ($index = $originalCount; $index < McpArtifactRequest::MAX_HEADER_FIELDS; $index++) {
        $request->server->set('HTTP_X_'.$index, '');
        $request->headers->set('X-'.$index, '');
    }
    $capture = McpArtifactRequest::capture($request);
    (new AcceptsJsonMiddleware())->handle($request, fn () => new Response());
    $capture->assertCurrent($request);
    expect($capture->accepts('text/csv; charset=UTF-8'))->toBeTrue();
})->with([true, false]);

it('measures the exact per-field byte boundary rather than a proxy size', function (int $extra) {
    $request = artifactRequest(['HTTP_X_TEST' => str_repeat('x', McpArtifactRequest::MAX_FIELD_BYTES - strlen('x-test') + $extra)]);
    if ($extra === 1) {
        assertArtifactHttpFailure(fn () => McpArtifactRequest::capture($request), 431);
    } else {
        $capture = McpArtifactRequest::capture($request);
        $capture->assertCurrent($request);
        expect($capture->accepts('application/json; charset=UTF-8'))->toBeTrue();
    }
})->with([0, 1]);

it('measures the exact aggregate header boundary before the documented Accept rewrite', function (int $extra) {
    $request = artifactRequest(['HTTP_ACCEPT' => '*/*']);
    for ($index = 0; $index < 4; $index++) {
        $request->server->set('HTTP_X_PAD_'.$index, str_repeat('x', 3500));
        $request->headers->set('X-Pad-'.$index, str_repeat('x', 3500));
    }
    $bytes = 0;
    foreach ($request->headers->all() as $name => $values) {
        foreach ($values as $value) {
            $bytes += strlen($name) + strlen($value) + 4;
        }
    }
    $padding = str_repeat('x', McpArtifactRequest::MAX_HEADER_BYTES - $bytes - strlen('x-final') - 4 + $extra);
    $request->server->set('HTTP_X_FINAL', $padding);
    $request->headers->set('X-Final', $padding);
    if ($extra === 1) {
        assertArtifactHttpFailure(fn () => McpArtifactRequest::capture($request), 431);
    } else {
        $capture = McpArtifactRequest::capture($request);
        (new AcceptsJsonMiddleware())->handle($request, fn () => new Response());
        $capture->assertCurrent($request);
        expect($capture->accepts('text/csv; charset=UTF-8'))->toBeTrue();
    }
})->with([0, 1]);
