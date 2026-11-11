<?php

use App\Http\Middleware\AcceptsJsonMiddleware;
use App\Http\Middleware\Mcp\McpArtifactHttpBoundary;
use App\Service\Mcp\Http\McpArtifactHttpException;
use App\Service\Mcp\Http\McpArtifactRequest;
use App\Service\Mcp\Transport\McpTransportPolicy;
use Illuminate\Container\Container;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

function artifactBoundaryRequest(string $accept = '*/*', array $headers = []): Request
{
    return Request::create('/mcp/artifacts/00000000-0000-4000-8000-000000000001/content', server: [
        'HTTP_ACCEPT' => $accept,
        ...$headers,
    ]);
}

it('fails closed before downstream execution when a genuine early capture is absent or forged', function (mixed $capture) {
    $request = artifactBoundaryRequest();
    if ($capture !== null) {
        $request->attributes->set(McpArtifactHttpBoundary::CAPTURE_ATTRIBUTE, $capture);
    }
    $called = false;
    try {
        (new McpArtifactHttpBoundary(new McpTransportPolicy()))->handle($request, function () use (&$called) {
            $called = true;

            return new Response();
        });
        test()->fail('An uncaptured request was accepted.');
    } catch (McpArtifactHttpException $exception) {
        expect($exception->getStatusCode())->toBe(503)->and($called)->toBeFalse();
    }
})->with([[null], [true], [[]], [['accept' => '*/*']]]);

it('rejects repeated capture rather than overwriting provenance', function () {
    $request = artifactBoundaryRequest();
    McpArtifactHttpBoundary::capture($request);

    expect(fn () => McpArtifactHttpBoundary::capture($request))->toThrow(McpArtifactHttpException::class);
});

it('stores only request-local capture state without keeping the original request alive', function () {
    $request = artifactBoundaryRequest();
    McpArtifactHttpBoundary::capture($request);
    $capture = $request->attributes->get(McpArtifactHttpBoundary::CAPTURE_ATTRIBUTE);
    $weak = WeakReference::create($request);
    unset($request);

    expect($capture)->toBeInstanceOf(McpArtifactRequest::class)->and($weak->get())->toBeNull();
});

it('preserves complete representation bytes and fixed headers after actual Accept normalization', function (string $mime) {
    $request = artifactBoundaryRequest($mime);
    McpArtifactHttpBoundary::capture($request);
    (new AcceptsJsonMiddleware())->handle($request, fn () => new Response());
    $body = $mime === 'text/csv' ? "name\nsynthetic\n" : '{"data":"synthetic"}';
    $file = new Response($body, 200, [
        'Content-Type' => $mime.'; charset=UTF-8',
        'Content-Length' => (string) strlen($body),
        'Content-Disposition' => 'attachment; filename=formy-submissions-00000000-0000-4000-8000-000000000001.csv',
    ]);
    $response = (new McpArtifactHttpBoundary(new McpTransportPolicy()))->handle($request, fn () => $file);

    expect($response)->toBe($file)
        ->and($response->getContent())->toBe($body)
        ->and($response->headers->get('Content-Length'))->toBe((string) strlen($body))
        ->and($response->headers->get('Content-Disposition'))->toBe($file->headers->get('Content-Disposition'))
        ->and($response->headers->get('Content-Type'))->toBe($mime.'; charset=UTF-8')
        ->and($response->headers->get('Cache-Control'))->toContain('private', 'no-store', 'max-age=0')
        ->and($response->headers->get('Content-Security-Policy'))->toBe("sandbox; default-src 'none'")
        ->and($response->headers->get('X-Content-Type-Options'))->toBe('nosniff')
        ->and($response->headers->get('Accept-Ranges'))->toBe('none');
})->with(['text/csv', 'application/json']);

it('returns a truthful fixed406 rather than serving a prohibited representation', function () {
    $request = artifactBoundaryRequest('text/csv;q=0, */*;q=1');
    McpArtifactHttpBoundary::capture($request);
    $file = new Response('synthetic', 200, ['Content-Type' => 'text/csv; charset=UTF-8']);
    try {
        (new McpArtifactHttpBoundary(new McpTransportPolicy()))->handle($request, fn () => $file);
        test()->fail('An unacceptable file was returned.');
    } catch (McpArtifactHttpException $exception) {
        $response = $exception->toMcpResponse($request);
        expect($response->getStatusCode())->toBe(406)
            ->and($response->getContent())->not->toContain('synthetic')
            ->and($response->headers->get('Content-Disposition'))->toBeNull();
    }
});

it('never passes a redirect, conditional304, partial206 or other success-shaped response through', function (int $status, string $mime) {
    $request = artifactBoundaryRequest();
    McpArtifactHttpBoundary::capture($request);
    $response = new Response('synthetic', $status, ['Content-Type' => $mime]);

    expect(fn () => (new McpArtifactHttpBoundary(new McpTransportPolicy()))->handle($request, fn () => $response))
        ->toThrow(LogicException::class);
})->with([[302, 'text/html'], [304, 'text/csv'], [206, 'text/csv'], [204, 'application/json'], [200, 'text/html']]);

it('preserves reviewed auth/rate/readiness statuses and challenge headers while removing cache and redirect paths', function (int $status) {
    $response = new Response('fixed failure', $status, [
        'WWW-Authenticate' => 'Bearer realm="synthetic"',
        'Retry-After' => '60',
        'ETag' => '"synthetic"',
        'Last-Modified' => 'Mon, 21 Sep 2026 00:00:00 GMT',
        'Content-Range' => 'bytes 0-3/4',
        'Location' => 'https://example.test/private',
        'X-Sendfile' => '/private/synthetic',
        'X-Accel-Redirect' => '/private/synthetic',
        'Access-Control-Allow-Origin' => '*',
        'Access-Control-Allow-Credentials' => 'true',
    ]);
    $secured = McpArtifactHttpBoundary::secure($response);

    expect($secured)->toBe($response)
        ->and($secured->getStatusCode())->toBe($status)
        ->and($secured->headers->get('WWW-Authenticate'))->toBe('Bearer realm="synthetic"')
        ->and($secured->headers->get('Retry-After'))->toBe('60');
    foreach (['ETag', 'Last-Modified', 'Content-Range', 'Location', 'X-Sendfile', 'X-Accel-Redirect', 'Access-Control-Allow-Origin', 'Access-Control-Allow-Credentials'] as $name) {
        expect($secured->headers->has($name))->toBeFalse();
    }
})->with([401, 403, 404, 429, 500, 503]);

it('enforces exact Origin policy at early capture and refreshes it before downstream execution', function () {
    $previous = Container::getInstance();
    $container = new Container();
    $container->instance(McpTransportPolicy::class, new McpTransportPolicy(['https://client.example.test']));
    Container::setInstance($container);
    try {
        $request = artifactBoundaryRequest(headers: ['HTTP_ORIGIN' => 'https://client.example.test']);
        McpArtifactHttpBoundary::capture($request);
        $called = false;
        try {
            (new McpArtifactHttpBoundary(new McpTransportPolicy()))->handle($request, function () use (&$called) {
                $called = true;

                return new Response();
            });
            test()->fail('A withdrawn Origin decision was retained.');
        } catch (McpArtifactHttpException $exception) {
            expect($exception->getStatusCode())->toBe(403)->and($called)->toBeFalse();
        }
        foreach (['null', 'https://untrusted.example', 'https://client.example.test.evil.test'] as $origin) {
            try {
                McpArtifactHttpBoundary::capture(artifactBoundaryRequest(headers: ['HTTP_ORIGIN' => $origin]));
                test()->fail('An unapproved Origin was captured.');
            } catch (McpArtifactHttpException $exception) {
                expect($exception->getStatusCode())->toBe(403);
            }
        }
    } finally {
        Container::setInstance($previous);
    }
});

it('renders only the finite private error vocabulary with fixed safe headers', function (int $status) {
    $request = artifactBoundaryRequest();
    $exception = new McpArtifactHttpException($status);
    $response = $exception->toMcpResponse($request);

    expect($response->getStatusCode())->toBe($status)
        ->and($response->headers->get('Cache-Control'))->toContain('private', 'no-store')
        ->and($response->headers->get('Pragma'))->toBe('no-cache')
        ->and($response->headers->get('Expires'))->toBe('0')
        ->and($response->headers->get('Content-Security-Policy'))->toBe("sandbox; default-src 'none'")
        ->and($response->headers->get('X-Content-Type-Options'))->toBe('nosniff')
        ->and($response->headers->has('Content-Disposition'))->toBeFalse()
        ->and(array_keys($response->getData(true)))->toBe(['error', 'error_description']);
    if ($status === 405) {
        expect($response->headers->get('Allow'))->toBe('GET');
    }
})->with([400, 403, 404, 405, 406, 413, 415, 431, 503]);

it('rejects arbitrary error status or message injection', function () {
    expect(fn () => new McpArtifactHttpException(418))->toThrow(InvalidArgumentException::class);
});

it('prepares early HEAD405 responses without relying on a later router to suppress the body', function () {
    $request = Request::create('/mcp/artifacts/00000000-0000-4000-8000-000000000001/content', 'HEAD');
    $response = (new McpArtifactHttpException(405))->toMcpResponse($request);

    expect($response->getStatusCode())->toBe(405)
        ->and($response->getContent())->toBe('')
        ->and($response->headers->get('Allow'))->toBe('GET')
        ->and($response->headers->has('Content-Disposition'))->toBeFalse()
        ->and($response->headers->get('Content-Security-Policy'))->toBe("sandbox; default-src 'none'");
});
