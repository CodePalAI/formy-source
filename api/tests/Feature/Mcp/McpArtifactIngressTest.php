<?php

use App\Exceptions\Handler;
use App\Http\Kernel;
use App\Http\Middleware\AcceptsJsonMiddleware;
use App\Http\Middleware\AuthenticateJWT;
use App\Http\Middleware\DevCorsMiddleware;
use App\Http\Middleware\Mcp\McpEarlyHttpBoundary;
use App\Service\Mcp\Http\McpArtifactRoutes;
use App\Service\Mcp\Http\McpSafeHttpException;
use Illuminate\Contracts\Debug\ExceptionHandler;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use Illuminate\Testing\TestResponse;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Tests\Helpers\McpSafeFixtures as F;

function mcpArtifactIngressPath(): string
{
    return '/mcp/artifacts/'.F::UUID.'/content';
}

function assertMcpArtifactIngressHeaders(Response|TestResponse $response): void
{
    expect($response->headers->get('Cache-Control'))->toContain('private', 'no-store', 'max-age=0')
        ->and($response->headers->get('Pragma'))->toBe('no-cache')
        ->and($response->headers->get('Expires'))->toBe('0')
        ->and($response->headers->get('X-Content-Type-Options'))->toBe('nosniff')
        ->and($response->headers->get('Content-Security-Policy'))->toBe("sandbox; default-src 'none'")
        ->and($response->headers->get('Referrer-Policy'))->toBe('no-referrer')
        ->and($response->headers->get('Accept-Ranges'))->toBe('none');
    foreach (['ETag', 'Last-Modified', 'Content-Range', 'Location', 'X-Sendfile', 'X-Accel-Redirect', 'Access-Control-Allow-Origin', 'Access-Control-Allow-Credentials'] as $header) {
        expect($response->headers->has($header))->toBeFalse();
    }
}

beforeEach(function () {
    config(['app.debug' => true, 'app.dev_cors' => true, 'mcp.formy.artifacts.enabled' => false]);
    expect(app(ExceptionHandler::class))->toBeInstanceOf(Handler::class);
});

it('captures artifact input before generic body normalization browser JWT and CORS middleware', function () {
    $stack = (new ReflectionProperty(Kernel::class, 'middleware'))->getValue(app(Kernel::class));
    $early = array_search(McpEarlyHttpBoundary::class, $stack, true);
    expect($early)->not->toBeFalse();
    foreach ([
        DevCorsMiddleware::class,
        Illuminate\Http\Middleware\HandleCors::class,
        Illuminate\Foundation\Http\Middleware\ValidatePostSize::class,
        App\Http\Middleware\TrimStrings::class,
        App\Http\Middleware\ConvertEmptyStringsToNull::class,
        AuthenticateJWT::class,
        AcceptsJsonMiddleware::class,
    ] as $class) {
        $later = array_search($class, $stack, true);
        expect($later)->not->toBeFalse()->and($early)->toBeLessThan($later);
    }
});

it('keeps disabled unmatched and malformed artifact paths private', function (string $path) {
    $response = $this->get($path);
    $response->assertNotFound()->assertExactJson(['error' => 'not_found', 'error_description' => 'Not found.']);
    assertMcpArtifactIngressHeaders($response);
})->with([
    '/mcp/artifacts',
    '/mcp/artifacts/not-a-uuid/content',
    '/mcp/artifacts/'.F::UUID.'/content',
    '/api/mcp/artifacts/'.F::UUID.'/content',
    '/api/%6dcp/%61rtifacts/'.F::UUID.'/content',
    '/ignored/../mcp/artifacts/'.F::UUID.'/content',
    '/mcp/oauth/../artifacts/'.F::UUID.'/content',
]);

it('requires an actually installed matching named artifact route as well as the feature flag', function (string $installation) {
    config(['mcp.formy.artifacts.enabled' => true]);
    $calls = 0;
    $handler = function () use (&$calls) {
        $calls++;

        return response()->json(['unexpected_dispatch' => true]);
    };
    if ($installation === 'legacy') {
        Route::get(McpArtifactRoutes::PATH, $handler);
    } elseif ($installation === 'wrong-path') {
        Route::get('/mcp/connections/__tests/artifact-name', $handler)->name(McpArtifactRoutes::NAME);
    }
    Route::getRoutes()->refreshNameLookups();

    $response = $this->get(mcpArtifactIngressPath());
    $response->assertNotFound()->assertJsonMissingPath('unexpected_dispatch');
    expect($calls)->toBe(0);
    assertMcpArtifactIngressHeaders($response);
})->with(['missing', 'legacy', 'wrong-path']);

it('does not coerce malformed artifact exposure flags', function (mixed $enabled) {
    config(['mcp.formy.artifacts.enabled' => $enabled]);
    $response = $this->get(mcpArtifactIngressPath());

    $response->assertStatus(503)->assertJsonPath('error', 'operation_unavailable');
    assertMcpArtifactIngressHeaders($response);
})->with([1, 'true', null]);

it('rejects HEAD and CORS method shortcuts before any route lookup or file read', function (string $method) {
    $response = $this->call($method, mcpArtifactIngressPath(), server: [
        'HTTP_ORIGIN' => 'https://untrusted.example.test',
        'HTTP_ACCESS_CONTROL_REQUEST_METHOD' => 'GET',
    ]);

    $response->assertStatus(405)->assertHeader('Allow', 'GET');
    if ($method === 'HEAD') {
        expect($response->getContent())->toBe('');
    }
    assertMcpArtifactIngressHeaders($response);
})->with(['HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);

it('applies artifact framing header and Accept bounds before generic Laravel handling', function (array $server, int $status) {
    $response = $this->call('GET', mcpArtifactIngressPath(), server: $server);

    $response->assertStatus($status)->assertDontSee('PRIVATE_CANARY', false);
    assertMcpArtifactIngressHeaders($response);
})->with([
    [['CONTENT_LENGTH' => 'PRIVATE_CANARY'], 400],
    [['CONTENT_LENGTH' => '1'], 413],
    [['HTTP_TRANSFER_ENCODING' => 'chunked'], 400],
    [['HTTP_RANGE' => 'bytes=0-1'], 400],
    [['HTTP_IF_NONE_MATCH' => 'PRIVATE_CANARY'], 400],
    [['HTTP_ACCEPT' => 'text/csv;q=PRIVATE_CANARY'], 400],
    [['HTTP_X_OVERSIZED' => str_repeat('x', 4097)], 431],
]);

it('rejects raw artifact bodies and query strings without echoing their contents', function (string $kind) {
    $response = $this->call(
        'GET',
        mcpArtifactIngressPath().($kind === 'query' ? '?token=PRIVATE_CANARY' : ''),
        content: $kind === 'body' ? 'PRIVATE_CANARY' : null,
    );

    $response->assertStatus($kind === 'body' ? 413 : 400)->assertDontSee('PRIVATE_CANARY', false);
    assertMcpArtifactIngressHeaders($response);
})->with(['body', 'query']);

it('hardens real default Handler responses even when artifact capture has not run', function (int $status, string $method) {
    $request = Request::create(mcpArtifactIngressPath(), $method);
    $response = app(Handler::class)->render($request, new HttpException($status, 'PRIVATE_CANARY', headers: [
        'Retry-After' => '12',
        'ETag' => 'PRIVATE_CANARY',
        'Access-Control-Allow-Origin' => '*',
    ]));

    expect($response->getStatusCode())->toBe($status)
        ->and($response->getContent())->not->toContain('PRIVATE_CANARY')
        ->and($response->headers->get('Retry-After'))->toBe($status === 404 ? null : '12');
    if ($method === 'HEAD') {
        expect($response->getContent())->toBe('');
    }
    assertMcpArtifactIngressHeaders($response);
})->with([400, 401, 403, 404, 405, 413, 429, 500, 503])->with(['GET', 'HEAD']);

it('preserves explicit safe authentication challenges while removing artifact cache and redirect headers', function (string $method) {
    $challenge = 'Bearer resource_metadata="https://formy.example.test/.well-known/oauth-protected-resource"';
    $exception = new class ($challenge) extends RuntimeException implements McpSafeHttpException {
        public function __construct(private string $challenge)
        {
            parent::__construct('PRIVATE_CANARY');
        }

        public function toMcpResponse(Request $request): JsonResponse
        {
            return new JsonResponse(['error' => 'invalid_token'], 401, [
                'WWW-Authenticate' => $this->challenge,
                'ETag' => 'PRIVATE_CANARY',
                'Location' => 'https://untrusted.example.test/PRIVATE_CANARY',
                'Access-Control-Allow-Origin' => '*',
            ]);
        }
    };
    $response = app(Handler::class)->render(Request::create(mcpArtifactIngressPath(), $method), $exception);

    expect($response->getStatusCode())->toBe(401)
        ->and($response->headers->get('WWW-Authenticate'))->toBe($challenge)
        ->and($response->getContent())->not->toContain('PRIVATE_CANARY');
    if ($method === 'HEAD') {
        expect($response->getContent())->toBe('');
    }
    assertMcpArtifactIngressHeaders($response);
})->with(['GET', 'HEAD']);

it('does not apply artifact-specific headers to ordinary browser control errors', function () {
    $response = app(Handler::class)->render(
        Request::create('/mcp/connections/private'),
        new HttpException(403, 'PRIVATE_CANARY'),
    );

    expect($response->getStatusCode())->toBe(403)
        ->and($response->headers->get('Cache-Control'))->toContain('no-store')
        ->and($response->headers->has('Content-Security-Policy'))->toBeFalse()
        ->and($response->headers->has('Accept-Ranges'))->toBeFalse();
});
