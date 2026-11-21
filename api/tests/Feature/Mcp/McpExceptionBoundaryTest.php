<?php

use App\Exceptions\Handler;
use App\Service\Mcp\Http\McpRequestScope;
use App\Service\Mcp\Http\McpSafeHttpException;
use App\Service\Observability\SentryUrlScrubber;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Contracts\Debug\ShouldntReport;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Route;
use Illuminate\Validation\ValidationException;
use Psr\Log\LoggerInterface;
use Sentry\Breadcrumb;
use Sentry\Event;
use Sentry\State\HubInterface;
use Sentry\Tracing\Span;
use Sentry\Tracing\SpanContext;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

it('returns fixed noncacheable errors even in debug mode before a route exists', function (string $path) {
    config(['app.debug' => true]);

    $response = $this->getJson($path.'?access_token=private&code=private');

    $response->assertNotFound()
        ->assertHeader('Pragma', 'no-cache')
        ->assertHeader('Expires', '0')
        ->assertDontSee('private', false)
        ->assertDontSee('trace', false)
        ->assertDontSee('exception', false);
    expect($response->headers->get('Cache-Control'))->toContain('no-store');
})->with([
    '/mcp',
    '/mcp/oauth/not-a-route',
    '/mcp/consent-requests/private/bind',
    '/mcp/connections/private',
    '/.well-known/oauth-protected-resource/api/mcp',
]);

it('records unexpected failures without exception payloads or third party forwarding', function () {
    config(['app.debug' => true]);
    $request = Request::create('/mcp/oauth/token?code=private', 'POST', [
        'refresh_token' => 'private',
        'client_secret' => 'private',
    ]);
    $request->headers->set('Authorization', 'Bearer private');
    app()->instance('request', $request);

    $logger = Mockery::mock(LoggerInterface::class);
    $context = null;
    $logger->shouldReceive('error')->once()->with('MCP request failed.', Mockery::on(function (array $record) use (&$context) {
        $context = $record['mcp']->jsonSerialize();

        return ! str_contains(json_encode($record, JSON_THROW_ON_ERROR), 'private')
            && ! array_key_exists('exception', $record)
            && ! array_key_exists('trace', $record);
    }));
    Log::shouldReceive('channel')->once()->with('exceptions')->andReturn($logger);
    $hub = Mockery::mock(HubInterface::class);
    $hub->shouldNotReceive('captureException');
    $hub->shouldNotReceive('captureMessage');
    app()->instance('sentry', $hub);

    $handler = app(Handler::class);
    $exception = new RuntimeException('SQL with private credentials', 0, new LogicException('private'));
    $handler->report($exception);
    $response = $handler->render($request, $exception);

    expect($response->getStatusCode())->toBe(500)
        ->and($response->getContent())->not->toContain('private')
        ->and($response->getData(true)['error'])->toBe('server_error')
        ->and($response->getData(true)['error_reference'])->toBe($context['error_reference'])
        ->and($context['exception_type'])->toBe(RuntimeException::class)
        ->and($context['endpoint'])->toBe('oauth');
});

it('redacts framework denials while preserving safe statuses and headers', function (Throwable $exception, int $status) {
    $request = Request::create('/mcp/consent-requests/private/decision', 'POST', ['decision_token' => 'private']);
    app()->instance('request', $request);
    $response = app(Handler::class)->render($request, $exception);

    expect($response->getStatusCode())->toBe($status)
        ->and($response->getContent())->not->toContain('private')
        ->and($response->headers->get('Cache-Control'))->toContain('no-store');
})->with([
    [new AuthenticationException('private'), 401],
    [new AuthorizationException('private'), 403],
    [new NotFoundHttpException('private'), 404],
    [new HttpException(413, 'private'), 413],
    [new HttpException(422, 'private'), 422],
    [new HttpException(429, 'private'), 429],
    [new HttpException(503, 'private'), 503],
]);

it('does not echo validation inputs or messages into global OAuth errors', function () {
    $request = Request::create('/mcp/consent-requests/private/decision');
    $exception = ValidationException::withMessages(['client_secret' => 'private']);
    $response = app(Handler::class)->render($request, $exception);

    expect($response->getStatusCode())->toBe(422)
        ->and($response->getContent())->not->toContain('private')
        ->not->toContain('client_secret');
});

it('does not echo exception headers which can contain credentials', function (int|string $retryAfter) {
    $request = Request::create('/mcp/oauth/token');
    $exception = new HttpException(429, 'private', null, [
        'Retry-After' => $retryAfter,
        'Allow' => 'POST, OPTIONS',
        'Location' => 'https://client.example/callback?code=private',
        'X-Debug' => 'private',
        'WWW-Authenticate' => 'Bearer error_description="private"',
    ]);
    $response = app(Handler::class)->render($request, $exception);

    expect($response->headers->get('Retry-After'))->toBe('30')
        ->and($response->headers->get('Allow'))->toBe('POST, OPTIONS')
        ->and($response->headers->has('Location'))->toBeFalse()
        ->and($response->headers->has('X-Debug'))->toBeFalse()
        ->and($response->headers->has('WWW-Authenticate'))->toBeFalse();
})->with([30, '30']);

it('rejects malformed retry headers without coercing unexpected scalar or structured values', function (mixed $retryAfter) {
    $request = Request::create('/mcp/oauth/token');
    $exception = new HttpException(429, 'private', null, ['Retry-After' => $retryAfter]);
    $response = app(Handler::class)->render($request, $exception);

    expect($response->getStatusCode())->toBe(429)
        ->and($response->headers->has('Retry-After'))->toBeFalse();
})->with([true, false, -1, 100000000, 1.5, 'private', "30\r\nprivate", [['30']], null]);

it('keeps expected denials out of exception logging without hiding unexpected failures', function () {
    app()->instance('request', Request::create('/mcp/oauth/token'));
    Log::shouldReceive('channel')->never();

    app(Handler::class)->report(new AuthenticationException('private'));
    app(Handler::class)->report(new NotFoundHttpException('private'));
});

it('preserves explicit safe OAuth errors through the real routing exception pipeline', function () {
    $exception = new class ('private') extends RuntimeException implements McpSafeHttpException, ShouldntReport {
        public function toMcpResponse(Request $request): JsonResponse
        {
            return new JsonResponse([
                'error' => 'invalid_grant',
                'error_description' => 'The authorization grant is invalid.',
            ], 400);
        }
    };
    Route::post('/mcp/oauth/__tests/denial', static function () use ($exception): never {
        throw $exception;
    });

    $this->postJson('/mcp/oauth/__tests/denial', ['code' => 'private'])
        ->assertBadRequest()
        ->assertJsonPath('error', 'invalid_grant')
        ->assertJsonMissingPath('exception')
        ->assertDontSee('private', false)
        ->assertHeader('Pragma', 'no-cache');
});

it('does not trust an arbitrary exception render method with credentials', function () {
    $exception = new class ('private') extends RuntimeException implements ShouldntReport {
        public function render(Request $request): JsonResponse
        {
            return new JsonResponse(['secret' => $this->getMessage()], 500);
        }
    };

    $response = app(Handler::class)->render(Request::create('/mcp/oauth/token'), $exception);
    expect($response->getContent())->not->toContain('private')
        ->not->toContain('secret');
});

it('keeps unrelated API response behavior unchanged', function () {
    Route::get('/__tests/non-mcp-failure', fn () => abort(409, 'Ordinary conflict.'));

    $this->getJson('/__tests/non-mcp-failure')
        ->assertStatus(409)
        ->assertJsonPath('message', 'Ordinary conflict.')
        ->assertJsonMissingPath('error_reference');
});

it('never flashes OAuth or consent credentials to a session', function () {
    $keys = (new ReflectionClass(Handler::class))->getDefaultProperties()['dontFlash'];

    foreach (['access_token', 'refresh_token', 'client_secret', 'code', 'code_verifier', 'handoff', 'decision_token', 'two_factor_code'] as $key) {
        expect($keys)->toContain($key);
    }
});

it('suppresses sensitive request events and transactions even with no active request', function (string $path) {
    $event = Event::createEvent();
    $event->setRequest(['url' => 'https://formy.example'.$path.'?code=private', 'data' => ['secret' => 'private']]);
    $transaction = Event::createTransaction();
    $transaction->setRequest($event->getRequest());

    expect(SentryUrlScrubber::scrubEvent($event))->toBeNull()
        ->and(SentryUrlScrubber::scrubTransaction($transaction))->toBeNull();
})->with([
    '/mcp',
    '/api/mcp/oauth/token',
    '/mcp/connections/private',
    '/.well-known/oauth-protected-resource/mcp',
    '/ignored/../mcp/oauth/token',
    '/api/./mcp/approvals/private/decision',
]);

it('suppresses requestless telemetry and breadcrumbs while MCP credentials are in scope', function () {
    app()->instance('request', Request::create('/mcp/oauth/token'));
    $event = Event::createEvent();
    $event->setExtra(['sql' => 'private']);
    $breadcrumb = new Breadcrumb(Breadcrumb::LEVEL_ERROR, Breadcrumb::TYPE_DEFAULT, 'db', 'private');

    expect(SentryUrlScrubber::scrubEvent($event))->toBeNull()
        ->and(SentryUrlScrubber::scrubTransaction(Event::createTransaction()))->toBeNull()
        ->and(SentryUrlScrubber::scrubBreadcrumb($breadcrumb))->toBeNull();

    app()->instance('request', Request::create('/open/forms'));
    expect(SentryUrlScrubber::scrubEvent($event))->toBe($event)
        ->and(SentryUrlScrubber::scrubBreadcrumb($breadcrumb))->toBe($breadcrumb)
        ->and(McpRequestScope::currentEndpoint())->toBeNull();
});

it('redacts MCP URL references outside the sensitive request itself', function () {
    $url = 'https://formy.example/mcp/consent-requests/private?decision_token=private';
    $breadcrumb = new Breadcrumb(Breadcrumb::LEVEL_INFO, Breadcrumb::TYPE_HTTP, 'http', null, ['url' => $url]);
    $span = new Span(SpanContext::make()->setOp('http.client'));
    $span->setData(['url' => $url]);
    $span->setDescription('POST '.$url);
    $transaction = Event::createTransaction();
    $transaction->setSpans([$span]);

    expect(SentryUrlScrubber::scrubBreadcrumb($breadcrumb)->getMetadata()['url'])->toBe('[redacted-mcp-url]');
    $scrubbedSpan = SentryUrlScrubber::scrubTransaction($transaction)->getSpans()[0];
    expect($scrubbedSpan->getData()['url'])->toBe('[redacted-mcp-url]')
        ->and($scrubbedSpan->getDescription())->toBe('POST [redacted-mcp-url]');
});
