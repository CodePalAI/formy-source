<?php

use App\Exceptions\Handler;
use App\Logging\McpLogProcessor;
use App\Logging\RedactMcpLogs;
use App\Service\Mcp\Http\McpLogEvent;
use App\Service\Mcp\Observability\McpPrivateExecution;
use App\Service\Mcp\Observability\McpPrivateExecutionFailure;
use App\Service\Observability\SentryUrlScrubber;
use Illuminate\Container\Container;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Context;
use Illuminate\Support\Facades\Log;
use Monolog\Handler\TestHandler;
use Monolog\Level;
use Monolog\LogRecord;
use Sentry\Breadcrumb;
use Sentry\ClientBuilder;
use Sentry\Event;
use Sentry\EventHint;
use Sentry\ExceptionDataBag;
use Sentry\Logs\Log as SentryLog;
use Sentry\Logs\LogLevel;
use Sentry\Options;
use Sentry\SentrySdk;
use Sentry\State\Hub;
use Sentry\State\HubInterface;
use Sentry\State\Scope;
use Sentry\Tracing\SpanContext;
use Sentry\Tracing\TransactionContext;
use Sentry\Transport\Result;
use Sentry\Transport\ResultStatus;
use Sentry\Transport\TransportInterface;
use Symfony\Component\Console\Output\BufferedOutput;
use Symfony\Component\Console\Output\OutputInterface;
use Symfony\Component\Process\Process;

beforeEach(function () {
    $this->mcpOriginalHub = SentrySdk::getCurrentHub();
    $this->mcpOriginalTraceSetting = ini_get('zend.exception_ignore_args');
    $this->mcpCapturedEvents = new ArrayObject();
    $transport = new class ($this->mcpCapturedEvents) implements TransportInterface {
        public function __construct(private ArrayObject $events)
        {
        }

        public function send(Event $event): Result
        {
            $this->events[] = $event;

            return new Result(ResultStatus::success());
        }

        public function close(?int $timeout = null): Result
        {
            return new Result(ResultStatus::success());
        }
    };
    $client = (new ClientBuilder(new Options([
        'dsn' => 'https://public@example.test/1',
        'default_integrations' => false,
        'traces_sample_rate' => 1.0,
        'before_send' => [SentryUrlScrubber::class, 'scrubEvent'],
        'before_send_transaction' => [SentryUrlScrubber::class, 'scrubTransaction'],
        'before_breadcrumb' => [SentryUrlScrubber::class, 'scrubBreadcrumb'],
        'before_send_log' => [SentryUrlScrubber::class, 'scrubLog'],
    ])))->setTransport($transport)->getClient();
    SentrySdk::setCurrentHub(new Hub($client));
    app()->instance('request', Request::create('/ordinary'));
});

afterEach(function () {
    SentrySdk::setCurrentHub($this->mcpOriginalHub);
    ini_set('zend.exception_ignore_args', $this->mcpOriginalTraceSetting);
    Context::flush();
    Log::withoutContext();
    Log::flushSharedContext();
    Log::forgetChannel('mcp_private_test');
    Log::forgetChannel('exceptions');
});

function mcpPrivateTestFailure(): McpPrivateExecutionFailure
{
    try {
        app(McpPrivateExecution::class)->run(function (): void {
            throw new RuntimeException('synthetic-private-execution-secret');
        });
    } catch (McpPrivateExecutionFailure $failure) {
        return $failure;
    }

    throw new LogicException('Expected the private execution failure.');
}

it('isolates nested synchronous work without retaining a request or leaking scope to another job', function () {
    $scope = app(McpPrivateExecution::class);
    $reference = null;
    $scope->run(function () use ($scope, &$reference): void {
        $reference = McpPrivateExecution::currentEvent()->jsonSerialize()['error_reference'];
        $scope->run(function () use ($reference): void {
            expect(McpPrivateExecution::currentEvent()->jsonSerialize())->toBe([
                'error_reference' => $reference,
                'endpoint' => 'worker',
            ]);
        });
        expect(McpPrivateExecution::currentEvent()->jsonSerialize()['error_reference'])->toBe($reference);
    });
    expect(McpPrivateExecution::currentEvent())->toBeNull();

    $scope->run(function () use ($reference): void {
        expect(McpPrivateExecution::currentEvent()->jsonSerialize()['error_reference'])->not->toBe($reference);
    });
    app()->forgetScopedInstances();
    expect(app(McpPrivateExecution::class))->not->toBe($scope)
        ->and(McpPrivateExecution::currentEvent())->toBeNull();
});

it('removes managed service logs and shared diagnostic context during non-HTTP work', function () {
    config(['logging.channels.mcp_private_test' => [
        'driver' => 'monolog',
        'handler' => TestHandler::class,
        'tap' => [RedactMcpLogs::class],
    ]]);
    Log::shareContext(['credential' => 'synthetic-private-execution-secret']);
    Context::add('provider_body', 'synthetic-private-execution-secret');
    $logger = Log::channel('mcp_private_test');

    $failureMetadata = null;
    try {
        app(McpPrivateExecution::class)->run(function () use ($logger): void {
            $logger->error('synthetic-private-execution-secret', [
                'exception' => new RuntimeException('synthetic-private-execution-secret'),
                'mcp' => new class () implements JsonSerializable {
                    public function jsonSerialize(): never
                    {
                        throw new LogicException('Untrusted context must not be serialized.');
                    }
                },
            ]);
        });
    } catch (McpPrivateExecutionFailure $failure) {
        $failureMetadata = $failure->event->jsonSerialize();
    }
    expect($failureMetadata)->toBeNull();

    $record = $logger->getLogger()->getHandlers()[0]->getRecords()[0];
    expect($record->message)->toBe('MCP diagnostic.')
        ->and($record->level)->toBe(Level::Error)
        ->and($record->context['mcp']->jsonSerialize()['endpoint'])->toBe('worker')
        ->and(json_encode($record->toArray(), JSON_THROW_ON_ERROR))->not->toContain('synthetic-private-execution-secret');
});

it('protects execution and logging without an HTTP request binding', function () {
    $application = Container::getInstance();
    $container = new Container();
    $container->scoped(McpPrivateExecution::class);
    $record = null;
    try {
        Container::setInstance($container);
        $container->make(McpPrivateExecution::class)->run(function () use (&$record): void {
            $record = (new McpLogProcessor())(new LogRecord(
                new DateTimeImmutable(),
                'ordinary',
                Level::Error,
                'synthetic-private-execution-secret',
                [],
            ));
        });
    } finally {
        Container::setInstance($application);
    }
    expect($container->bound('request'))->toBeFalse()
        ->and($record->context['mcp']->jsonSerialize()['endpoint'])->toBe('worker')
        ->and(json_encode($record->toArray(), JSON_THROW_ON_ERROR))->not->toContain('synthetic-private-execution-secret');
});

it('constructs a detached value-free failure even when callers enable exception arguments', function (string $setting) {
    ini_set('zend.exception_ignore_args', $setting);
    $failure = mcpPrivateTestFailure();
    $metadata = $failure->event->jsonSerialize();

    expect($failure->getPrevious())->toBeNull()
        ->and($metadata['exception_type'])->toBe(RuntimeException::class)
        ->and($metadata['endpoint'])->toBe('worker')
        ->and($metadata['error_reference'])->toMatch('/^[a-f0-9-]{36}$/D')
        ->and(serialize($failure))->not->toContain('synthetic-private-execution-secret')
        ->and(ini_get('zend.exception_ignore_args'))->toBe($setting)
        ->and(McpPrivateExecution::currentEvent())->toBeNull();
    foreach ($failure->getTrace() as $frame) {
        if (! in_array($frame['function'] ?? null, ['include', 'include_once', 'require', 'require_once'], true)) {
            expect($frame['args'] ?? [])->toBe([]);
        }
    }
})->with(['0', '1']);

it('preserves the original private failure across nested scopes', function () {
    $scope = app(McpPrivateExecution::class);
    $nested = null;
    try {
        $scope->run(function () use ($scope, &$nested): void {
            $nested = mcpPrivateTestFailure();
            $scope->run(function () use ($nested): void {
                throw $nested;
            });
        });
    } catch (McpPrivateExecutionFailure $failure) {
        expect($failure)->toBe($nested);
    }
    expect($nested)->toBeInstanceOf(McpPrivateExecutionFailure::class)
        ->and(McpPrivateExecution::currentEvent())->toBeNull();
});

it('redacts SDK teardown failures and restores the private execution state', function () {
    $called = false;
    $hub = Mockery::mock(HubInterface::class);
    $hub->shouldReceive('getTransaction')->andReturnNull();
    $hub->shouldReceive('withScope')->once()->andReturnUsing(function (callable $callback): never {
        $callback(new Scope());
        throw new RuntimeException('synthetic-private-execution-secret');
    });
    SentrySdk::setCurrentHub($hub);
    try {
        app(McpPrivateExecution::class)->run(function () use (&$called): void {
            $called = true;
        });
        $this->fail('Teardown errors must not become successful execution.');
    } catch (McpPrivateExecutionFailure $failure) {
        expect($called)->toBeTrue()
            ->and($failure->getPrevious())->toBeNull()
            ->and(serialize($failure))->not->toContain('synthetic-private-execution-secret')
            ->and($failure->event->jsonSerialize()['exception_type'])->toBe(RuntimeException::class)
            ->and(McpPrivateExecution::currentEvent())->toBeNull();
    }
});

it('rejects unregistered or transient privacy scopes before invoking the callback', function (bool $registered) {
    $called = false;
    if ($registered) {
        app()->forgetScopedInstances();
        app()->bind(McpPrivateExecution::class);
    } else {
        app()->offsetUnset(McpPrivateExecution::class);
    }

    try {
        (new McpPrivateExecution())->run(function () use (&$called): void {
            $called = true;
        });
        $this->fail('An invalid privacy scope must not execute work.');
    } catch (McpPrivateExecutionFailure $failure) {
        expect($called)->toBeFalse()
            ->and($failure->event->jsonSerialize()['exception_type'])->toBe(LogicException::class)
            ->and(McpPrivateExecution::currentEvent())->toBeNull();
    }
})->with([false, true]);

it('rejects deferred or returned values rather than exporting work outside the boundary', function (string $kind) {
    $called = false;
    $work = match ($kind) {
        'generator' => function () use (&$called): Generator {
            $called = true;
            yield 'synthetic-private-execution-secret';
        },
        'promise' => fn () => new GuzzleHttp\Promise\Promise(),
        'object' => fn () => (object) ['value' => 'synthetic-private-execution-secret'],
    };
    expect(fn () => app(McpPrivateExecution::class)->run($work))->toThrow(McpPrivateExecutionFailure::class);
    expect($called)->toBeFalse()
        ->and(McpPrivateExecution::currentEvent())->toBeNull();
})->with(['generator', 'promise', 'object']);

it('redacts late wrapped failures and approved records after privacy scope restoration', function () {
    $failure = mcpPrivateTestFailure();
    $outer = new RuntimeException('synthetic-private-execution-secret', 0, $failure);
    $record = new LogRecord(
        new DateTimeImmutable(),
        'ordinary',
        Level::Error,
        'synthetic-private-execution-secret',
        ['exception' => $outer],
        ['data' => 'synthetic-private-execution-secret'],
        'synthetic-private-execution-secret',
    );
    $safe = (new McpLogProcessor())($record);
    expect($safe->context['mcp'])->toBe($failure->event)
        ->and(json_encode($safe->toArray(), JSON_THROW_ON_ERROR))->not->toContain('synthetic-private-execution-secret');

    $approved = $record->with(context: ['mcp' => $failure->event]);
    expect((new McpLogProcessor())($approved)->context['mcp'])->toBe($failure->event);
    $ordinary = $record->with(context: ['exception' => new RuntimeException('ordinary')]);
    expect((new McpLogProcessor())($ordinary))->toBe($ordinary);
});

it('keeps ordinary reused logging and Sentry scope intact after private execution', function () {
    $hub = SentrySdk::getCurrentHub();
    $hub->configureScope(fn (Scope $scope) => $scope->setTag('ordinary', 'retained'));
    $processor = new McpLogProcessor();
    $record = new LogRecord(new DateTimeImmutable(), 'ordinary', Level::Info, 'ordinary', []);
    app(McpPrivateExecution::class)->run(function () use ($processor, $record): void {
        expect($processor($record)->channel)->toBe('mcp');
    });
    expect($processor($record))->toBe($record);
    $hub->captureMessage('ordinary');
    expect($this->mcpCapturedEvents)->toHaveCount(1)
        ->and($this->mcpCapturedEvents[0]->getTags())->toBe(['ordinary' => 'retained']);
});

it('suppresses direct Sentry events breadcrumbs logs and late private exceptions through the real SDK', function () {
    $hub = SentrySdk::getCurrentHub();
    app(McpPrivateExecution::class)->run(function () use ($hub): void {
        $hub->captureException(new RuntimeException('synthetic-private-execution-secret'));
        $hub->addBreadcrumb(new Breadcrumb(Breadcrumb::LEVEL_ERROR, 'test', 'test', 'synthetic-private-execution-secret'));
        $log = new SentryLog(microtime(true), str_repeat('a', 32), LogLevel::error(), 'synthetic-private-execution-secret');
        expect(SentryUrlScrubber::scrubLog($log))->toBeNull();
    });
    $failure = mcpPrivateTestFailure();
    $hub->captureException(new RuntimeException('synthetic-private-execution-secret', 0, $failure));
    $event = Event::createEvent()->setExceptions([new ExceptionDataBag($failure)]);
    expect(SentryUrlScrubber::scrubEvent($event))->toBeNull()
        ->and(SentryUrlScrubber::scrubEvent(Event::createEvent(), EventHint::fromArray(['exception' => $failure])))->toBeNull()
        ->and($this->mcpCapturedEvents)->toHaveCount(0);
    $hub->captureMessage('ordinary');
    expect($this->mcpCapturedEvents)->toHaveCount(1)
        ->and($this->mcpCapturedEvents[0]->getBreadcrumbs())->toBe([]);
});

it('marks real transactions permanently private when they finish after the scope exits', function (bool $startInside) {
    $hub = SentrySdk::getCurrentHub();
    $transaction = null;
    $start = function () use ($hub, &$transaction): void {
        $context = new TransactionContext();
        $context->setName('ordinary-worker')->setSampled(true);
        $transaction = $hub->startTransaction($context);
        $hub->setSpan($transaction);
    };
    if (! $startInside) {
        $start();
    }

    app(McpPrivateExecution::class)->run(function () use ($startInside, $start, &$transaction): void {
        if ($startInside) {
            $start();
        }
        $context = new SpanContext();
        $context->setDescription('synthetic-private-execution-secret');
        $transaction->setData(['body' => 'synthetic-private-execution-secret']);
        $transaction->startChild($context)->setData(['body' => 'synthetic-private-execution-secret'])->finish();
    });
    expect(McpPrivateExecution::currentEvent())->toBeNull()
        ->and($transaction->getTags()[McpPrivateExecution::SENTRY_TAG])->toBe('1');
    $transaction->finish();
    expect($this->mcpCapturedEvents)->toHaveCount(0);

    $control = new TransactionContext();
    $control->setName('ordinary-control')->setSampled(true);
    $hub->startTransaction($control)->finish();
    expect($this->mcpCapturedEvents)->toHaveCount(1);
})->with([false, true]);

it('sanitizes reporting rendering and verbose console output both during and after private work', function () {
    config(['app.debug' => true, 'logging.channels.exceptions' => [
        'driver' => 'monolog',
        'handler' => TestHandler::class,
        'tap' => [RedactMcpLogs::class],
    ]]);
    Log::forgetChannel('exceptions');
    $handler = app(Handler::class);
    app(McpPrivateExecution::class)->run(function () use ($handler): void {
        $exception = new RuntimeException('synthetic-private-execution-secret');
        $handler->report($exception);
        $response = $handler->render(Request::create('/ordinary'), $exception);
        $output = new BufferedOutput(OutputInterface::VERBOSITY_DEBUG);
        $handler->renderForConsole($output, $exception);
        expect($response->getStatusCode())->toBe(500)
            ->and($response->getContent().$output->fetch())->not->toContain('synthetic-private-execution-secret');
    });
    $failure = mcpPrivateTestFailure();
    $outer = new RuntimeException('synthetic-private-execution-secret', 0, $failure);
    $handler->report($outer);
    $response = $handler->render(Request::create('/ordinary'), $outer);
    $output = new BufferedOutput(OutputInterface::VERBOSITY_DEBUG);
    $handler->renderForConsole($output, $outer);
    $records = Log::channel('exceptions')->getLogger()->getHandlers()[0]->getRecords();
    expect($records)->toHaveCount(2)
        ->and($response->headers->get('Cache-Control'))->toContain('no-store')
        ->and(json_encode(array_map(fn (LogRecord $record) => $record->toArray(), $records), JSON_THROW_ON_ERROR))
        ->not->toContain('synthetic-private-execution-secret')
        ->and($response->getContent().$output->fetch())->not->toContain('synthetic-private-execution-secret')
        ->and($this->mcpCapturedEvents)->toHaveCount(0);
});

it('keeps the HTTP and nested worker error reference correlated', function () {
    $request = Request::create('/mcp/oauth/token');
    app()->instance('request', $request);
    $failure = mcpPrivateTestFailure();
    $response = app(Handler::class)->render($request, $failure);
    $body = json_decode($response->getContent(), true, flags: JSON_THROW_ON_ERROR);
    expect($body['error_reference'])->toBe($failure->event->jsonSerialize()['error_reference']);
});

it('conservatively bounds late exception-chain inspection', function () {
    $exception = new RuntimeException('synthetic-private-execution-secret');
    for ($depth = 0; $depth < 65; $depth++) {
        $exception = new RuntimeException('synthetic-private-execution-secret', 0, $exception);
    }
    $event = McpPrivateExecutionFailure::eventFor($exception);
    expect($event)->toBeInstanceOf(McpLogEvent::class)
        ->and(json_encode($event, JSON_THROW_ON_ERROR))->not->toContain('synthetic-private-execution-secret');
});

it('fails before work and reports a safe configuration failure when trace settings cannot be changed', function () {
    $process = new Process([
        PHP_BINARY, '-d', 'zend.exception_ignore_args=0', '-d', 'disable_functions=ini_set',
        base_path('tests/Mcp/Fixtures/private-execution.php'),
    ], base_path());
    $process->setTimeout(15)->mustRun();
    $result = json_decode($process->getOutput(), true, flags: JSON_THROW_ON_ERROR);
    expect($result)->toBe(['called' => false, 'configuration_failure' => true, 'redacted' => true, 'sentry_suppressed' => true])
        ->and($process->getErrorOutput())->toBe('');
});
