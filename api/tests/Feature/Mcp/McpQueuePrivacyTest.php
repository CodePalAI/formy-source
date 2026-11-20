<?php

use App\Exceptions\Handler;
use App\Jobs\Mcp\ExecuteMcpEffect;
use App\Logging\RedactMcpLogs;
use App\Service\Mcp\Observability\McpPrivateExecution;
use App\Service\Mcp\Observability\McpPrivateExecutionFailure;
use App\Service\Mcp\Observability\McpPrivateQueueDispatch;
use App\Service\Mcp\Operations\EffectExecutors;
use App\Service\Mcp\Operations\EffectState;
use App\Service\Mcp\Operations\OperationMaintenance;
use App\Service\Mcp\Operations\OutboxDispatcher;
use App\Service\Mcp\Operations\OutboxWorker;
use App\Service\Observability\SentryUrlScrubber;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Contracts\Debug\ExceptionHandler;
use Illuminate\Http\Request;
use Illuminate\Queue\Events\JobFailed;
use Illuminate\Queue\Events\JobProcessed;
use Illuminate\Queue\Events\JobProcessing;
use Illuminate\Queue\Events\JobQueued;
use Illuminate\Queue\Events\JobQueueing;
use Illuminate\Queue\Queue as FrameworkQueue;
use Illuminate\Queue\TimeoutExceededException;
use Illuminate\Queue\WorkerOptions;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Context;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Monolog\Handler\TestHandler;
use Sentry\ClientBuilder;
use Sentry\Event as SentryEvent;
use Sentry\Laravel\Features\QueueIntegration;
use Sentry\Options;
use Sentry\SentrySdk;
use Sentry\State\Hub;
use Sentry\State\Scope;
use Sentry\Tracing\PropagationContext;
use Sentry\Tracing\TransactionContext;
use Sentry\Transport\Result;
use Sentry\Transport\ResultStatus;
use Sentry\Transport\TransportInterface;
use Symfony\Component\Console\Input\ArrayInput;
use Symfony\Component\Console\Output\BufferedOutput;
use Symfony\Component\Console\Output\OutputInterface;
use Tests\Helpers\McpOperations;
use Tests\Helpers\McpOperationTestExecutor;
use Tests\Helpers\McpOrdinaryQueueTestJob;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    $this->realQueue = Queue::getFacadeRoot();
    McpOperations::configure();
    McpOperations::schema();
    config([
        'queue.default' => 'database',
        'queue.connections.database.connection' => 'sqlite',
        'queue.failed.database' => 'sqlite',
        'sentry.tracing.queue_jobs' => true,
        'sentry.tracing.queue_job_transactions' => true,
        'sentry.breadcrumbs.queue_info' => true,
    ]);
    foreach (['mcp_queue_privacy', 'exceptions'] as $channel) {
        config(["logging.channels.{$channel}" => [
            'driver' => 'monolog', 'handler' => TestHandler::class, 'tap' => [RedactMcpLogs::class],
        ]]);
        Log::forgetChannel($channel);
    }
    $this->originalHub = SentrySdk::getCurrentHub();
    $this->originalTraceSetting = ini_get('zend.exception_ignore_args');
    $this->eventsSent = new ArrayObject();
    $transport = new class ($this->eventsSent) implements TransportInterface {
        public function __construct(private ArrayObject $events)
        {
        }

        public function send(SentryEvent $event): Result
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
        'send_default_pii' => true,
        'before_send' => [SentryUrlScrubber::class, 'scrubEvent'],
        'before_send_transaction' => [SentryUrlScrubber::class, 'scrubTransaction'],
        'before_breadcrumb' => [SentryUrlScrubber::class, 'scrubBreadcrumb'],
    ])))->setTransport($transport)->getClient();
    SentrySdk::setCurrentHub(new Hub($client));
    (new QueueIntegration(app()))->onBoot(app('events'));
    app()->instance('request', Request::create('/ordinary'));
    expect(app(ExceptionHandler::class))->toBeInstanceOf(Handler::class);
});

afterEach(function () {
    SentrySdk::setCurrentHub($this->originalHub);
    ini_set('zend.exception_ignore_args', $this->originalTraceSetting);
    Context::flush();
    Log::withoutContext();
    Log::flushSharedContext();
    Log::forgetChannel('mcp_queue_privacy');
    Log::forgetChannel('exceptions');
    FrameworkQueue::createPayloadUsing(null);
});

function mcpQueueHostileContext(): array
{
    Context::add('visible', 'queue-visible-private-sentinel');
    Context::addHidden('hidden', ['secret' => 'queue-hidden-private-sentinel']);
    Log::shareContext(['shared' => 'queue-shared-private-sentinel']);
    $hub = SentrySdk::getCurrentHub();
    $hub->configureScope(function (Scope $scope): void {
        $scope->setUser(['email' => 'queue-user-private-sentinel@example.test']);
        $scope->setExtra('private', 'queue-extra-private-sentinel');
        $scope->setPropagationContext(PropagationContext::fromHeaders(
            str_repeat('a', 32).'-'.str_repeat('b', 16).'-1',
            'sentry-transaction=queue-baggage-private-sentinel',
        ));
    });
    $transaction = $hub->startTransaction((new TransactionContext())
        ->setName('queue-transaction-private-sentinel')->setOp('test')->setSampled(true));
    $hub->setSpan($transaction);

    return [
        'visible' => Context::all(), 'hidden' => Context::allHidden(),
        'shared' => Log::sharedContext(), 'span' => $transaction,
        'trace' => \Sentry\getTraceparent(), 'baggage' => \Sentry\getBaggage(),
    ];
}

function mcpQueueAssertRestored(array $before): void
{
    expect(Context::all())->toBe($before['visible'])
        ->and(Context::allHidden())->toBe($before['hidden'])
        ->and(Log::sharedContext())->toBe($before['shared'])
        ->and(SentrySdk::getCurrentHub()->getSpan())->toBe($before['span'])
        ->and(\Sentry\getTraceparent())->toBe($before['trace'])
        ->and(\Sentry\getBaggage())->toBe($before['baggage'])
        ->and(McpPrivateExecution::currentEvent())->toBeNull();
}

function mcpQueueAssertSafeFailure(McpPrivateExecutionFailure $failure): void
{
    expect($failure->getPrevious())->toBeNull()
        ->and($failure->getMessage())->toBe('MCP execution failed.')
        ->and(serialize($failure))->not->toContain('private-sentinel');
    foreach ($failure->getTrace() as $frame) {
        if (! in_array($frame['function'] ?? null, ['include', 'include_once', 'require', 'require_once'], true)) {
            expect($frame['args'] ?? [])->toBe([]);
        }
    }
}

function mcpQueueInterruptedProviderTimeout(\Illuminate\Contracts\Queue\Job $job, string $privateArgument): TimeoutExceededException
{
    return TimeoutExceededException::forJob($job);
}

it('proves the real framework propagates ordinary ambient context but isolates committed MCP payloads', function () {
    Queue::swap($this->realQueue);
    $before = mcpQueueHostileContext();
    Bus::dispatch(new McpOrdinaryQueueTestJob());
    $ordinary = DB::table('jobs')->where('queue', 'ordinary-test')->value('payload');
    expect($ordinary)->toContain('queue-visible-private-sentinel', 'queue-hidden-private-sentinel', 'queue-transaction-private-sentinel');

    Event::listen(JobQueueing::class, function (JobQueueing $event): void {
        if ($event->job instanceof ExecuteMcpEffect) {
            Log::channel('mcp_queue_privacy')->warning('queue-log-private-sentinel');
            expect(Context::all())->toBe([])->and(Context::allHidden())->toBe([]);
        }
    });
    $id = (string) Str::uuid();
    app(McpPrivateQueueDispatch::class)->dispatch($id);
    $raw = DB::table('jobs')->where('queue', 'mcp-effects')->value('payload');
    $payload = json_decode($raw, flags: JSON_THROW_ON_ERROR);
    expect($raw)->toContain($id)->not->toContain('private-sentinel', $before['trace'])
        ->and($payload->sentry_baggage_data)->toBe('')
        ->and($payload->data->commandName)->toBe(ExecuteMcpEffect::class)
        ->and($payload->data->command)->toBe(serialize(new ExecuteMcpEffect($id)))
        ->and(property_exists($payload, 'illuminate:log:context'))->toBeFalse();
    $records = Log::channel('mcp_queue_privacy')->getLogger()->getHandlers()[0]->getRecords();
    expect($records)->toHaveCount(1)->and($records[0]->message)->toBe('MCP diagnostic.')
        ->and(json_encode($records[0]->toArray(), JSON_THROW_ON_ERROR))->not->toContain('private-sentinel');
    mcpQueueAssertRestored($before);
    Log::channel('mcp_queue_privacy')->info('Ordinary caller diagnostic.');
    $records = Log::channel('mcp_queue_privacy')->getLogger()->getHandlers()[0]->getRecords();
    expect($records[1]->message)->toBe('Ordinary caller diagnostic.')
        ->and($records[1]->context['shared'])->toBe('queue-shared-private-sentinel');
    $before['span']->finish();
    expect($this->eventsSent)->toHaveCount(0);
});

it('restores caller context and detaches queue failures even when trace arguments are enabled', function () {
    Queue::swap($this->realQueue);
    ini_set('zend.exception_ignore_args', '0');
    $before = mcpQueueHostileContext();
    Event::listen(JobQueueing::class, function (JobQueueing $event): void {
        if ($event->job instanceof ExecuteMcpEffect) {
            throw new RuntimeException('queue-driver-private-sentinel');
        }
    });
    try {
        app(McpPrivateQueueDispatch::class)->dispatch((string) Str::uuid());
        $this->fail('Queue failure must remain explicit.');
    } catch (McpPrivateExecutionFailure $failure) {
        mcpQueueAssertSafeFailure($failure);
    }
    expect(DB::table('jobs')->count())->toBe(0)
        ->and(ini_get('zend.exception_ignore_args'))->toBe('0');
    mcpQueueAssertRestored($before);
});

it('rejects payload hooks before database persistence without losing the durable intent', function (string $mutation) {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    McpOperations::approve($fixture, $started)->assertOk();
    $operation = McpOperations::operation($started);
    $operation->effects()->update(['last_dispatched_at' => null]);
    app()->instance('request', Request::create('/ordinary'));
    Queue::swap($this->realQueue);
    $before = mcpQueueHostileContext();
    if ($mutation === 'dehydrated') {
        Context::dehydrating(function ($context): void {
            $context->addHidden('new_private', 'queue-dehydrated-private-sentinel');
        });
    } else {
        FrameworkQueue::createPayloadUsing(function ($connection, $queue, array $payload) use ($mutation): array {
            if (($payload['data']['command'] ?? null) instanceof ExecuteMcpEffect) {
                if ($mutation === 'command-state') {
                    $payload['data']['command']->chained = ['queue-command-private-sentinel'];
                } else {
                    $payload = match ($mutation) {
                        'custom' => [...$payload, 'custom' => 'queue-custom-private-sentinel'],
                        'data' => [...$payload, 'data' => [...$payload['data'], 'extra' => 'queue-data-private-sentinel']],
                        'display' => [...$payload, 'displayName' => 'queue-display-private-sentinel'],
                        'handler' => [...$payload, 'job' => 'queue-handler-private-sentinel'],
                        'baggage' => [...$payload, 'sentry_baggage_data' => 'queue-baggage-private-sentinel'],
                        'trace' => [...$payload, 'sentry_trace_parent_data' => str_repeat('c', 32).'-'.str_repeat('d', 16)],
                        'limit' => [...$payload, 'timeout' => 300],
                    };
                }
            }

            return $payload;
        });
    }
    expect(app(OutboxDispatcher::class)->dispatchOperation($operation->id))->toBe(0)
        ->and(DB::table('jobs')->count())->toBe(0)
        ->and($operation->effects()->where('state', 'pending')->count())->toBe(2)
        ->and($operation->effects()->sum('attempts'))->toBe(0)
        ->and(DB::table('mcp_test_commits')->count())->toBe(1)
        ->and(DB::table('mcp_test_provider_effects')->count())->toBe(0);
    $records = Log::channel('exceptions')->getLogger()->getHandlers()[0]->getRecords();
    expect($records)->toHaveCount(2);
    foreach ($records as $record) {
        expect($record->message)->toBe('MCP diagnostic.')
            ->and(json_encode($record->toArray(), JSON_THROW_ON_ERROR))->not->toContain('private-sentinel');
    }
    mcpQueueAssertRestored($before);
})->with(['custom', 'data', 'display', 'handler', 'baggage', 'trace', 'limit', 'command-state', 'dehydrated']);

it('rejects effect job disguises and direct ambient dispatch while preserving ordinary jobs', function (string $kind) {
    Queue::swap($this->realQueue);
    try {
        match ($kind) {
            'display-disguise' => app(McpPrivateExecution::class)->run(function (): void {
                Bus::dispatch(new McpOrdinaryQueueTestJob(ExecuteMcpEffect::class));
            }),
            'string-job' => app(McpPrivateExecution::class)->run(function (): void {
                Queue::push(ExecuteMcpEffect::class);
            }),
            'case-handler' => app(McpPrivateExecution::class)->run(function (): void {
                Queue::push('\\'.strtolower(ExecuteMcpEffect::class).'@handle');
            }),
            'direct' => Bus::dispatch(new ExecuteMcpEffect((string) Str::uuid())),
        };
        $this->fail('Only the private reviewed enqueue path is supported.');
    } catch (McpPrivateExecutionFailure $failure) {
        expect($failure->getPrevious())->toBeNull();
    }
    expect(DB::table('jobs')->count())->toBe(0)
        ->and((new ReflectionClass(ExecuteMcpEffect::class))->isFinal())->toBeTrue();
    Bus::dispatch(new McpOrdinaryQueueTestJob());
    expect(DB::table('jobs')->where('queue', 'ordinary-test')->count())->toBe(1);
})->with(['display-disguise', 'string-job', 'case-handler', 'direct']);

it('qualifies actual sync payloads and rejects hook metadata before resolving the worker', function (bool $inject) {
    Queue::swap($this->realQueue);
    config(['queue.default' => 'sync']);
    $before = mcpQueueHostileContext();
    $resolved = false;
    $bodies = [];
    app()->bind(OutboxWorker::class, function () use (&$resolved): never {
        $resolved = McpPrivateExecution::currentEvent() !== null;
        throw new RuntimeException('queue-worker-private-sentinel');
    });
    Event::listen(JobProcessing::class, function (JobProcessing $event) use (&$bodies): void {
        $bodies[] = $event->job->getRawBody();
    });
    if ($inject) {
        FrameworkQueue::createPayloadUsing(fn ($connection, $queue, array $payload) => [
            ...$payload, 'custom' => 'queue-sync-private-sentinel',
        ]);
    }
    ini_set('zend.exception_ignore_args', '0');
    try {
        app(McpPrivateQueueDispatch::class)->dispatch((string) Str::uuid());
        $this->fail('The explicit worker failure must not become a success.');
    } catch (McpPrivateExecutionFailure $failure) {
        mcpQueueAssertSafeFailure($failure);
    }
    expect($resolved)->toBe(! $inject)->and($bodies)->toHaveCount(1)
        ->and(DB::table('jobs')->count())->toBe(0)
        ->and(ini_get('zend.exception_ignore_args'))->toBe('0');
    if (! $inject) {
        expect($bodies[0])->not->toContain('private-sentinel');
    }
    mcpQueueAssertRestored($before);
})->with([false, true]);

it('runs real queued effects with unchanged accepted uncertain before-send and duplicate classifications', function (string $behavior, EffectState $state) {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    McpOperations::approve($fixture, $started)->assertOk();
    $operation = McpOperations::operation($started);
    $effect = $operation->effects()->first();
    $executor = new McpOperationTestExecutor();
    $executor->behavior = $behavior;
    app(EffectExecutors::class)->register('test.delivery', $executor);
    Queue::swap($this->realQueue);
    app()->instance('request', Request::create('/ordinary'));
    $processed = 0;
    Event::listen(JobProcessed::class, function () use (&$processed): void {
        $processed++;
    });
    foreach ([1, 2] as $_) {
        app(McpPrivateQueueDispatch::class)->dispatch($effect->id);
        app('queue.worker')->runNextJob('database', 'mcp-effects', new WorkerOptions(sleep: 0, maxTries: 1));
    }
    expect($processed)->toBe(2)
        ->and($effect->fresh()->state)->toBe($state)
        ->and($executor->calls)->toBe(1)
        ->and(DB::table('mcp_test_provider_effects')->count())->toBe($state === EffectState::Pending ? 0 : 1)
        ->and(DB::table('jobs')->count())->toBe(0)
        ->and(McpPrivateExecution::currentEvent())->toBeNull();
    $records = Log::channel('exceptions')->getLogger()->getHandlers()[0]->getRecords();
    foreach ($records as $record) {
        expect(json_encode($record->toArray(), JSON_THROW_ON_ERROR))->not->toContain('private');
    }
})->with([
    'accepted' => ['accepted', EffectState::Accepted],
    'uncertain' => ['timeout_after_send', EffectState::Uncertain],
    'before-send' => ['not_sent', EffectState::Pending],
]);

it('recovers ambiguous enqueue acknowledgements without claiming exactly-once queue delivery', function () {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    McpOperations::approve($fixture, $started)->assertOk();
    $operation = McpOperations::operation($started);
    $operation->effects()->update(['last_dispatched_at' => null]);
    $executor = new McpOperationTestExecutor();
    app(EffectExecutors::class)->register('test.delivery', $executor);
    Queue::swap($this->realQueue);
    app()->instance('request', Request::create('/ordinary'));
    $unacknowledged = true;
    Event::listen(JobQueued::class, function (JobQueued $event) use (&$unacknowledged): void {
        if ($unacknowledged && $event->job instanceof ExecuteMcpEffect) {
            throw new RuntimeException('queue-acknowledgement-private-sentinel');
        }
    });
    expect(app(OutboxDispatcher::class)->dispatchOperation($operation->id))->toBe(0)
        ->and(DB::table('jobs')->count())->toBe(2)
        ->and($operation->effects()->where('state', 'pending')->count())->toBe(2)
        ->and($operation->effects()->sum('attempts'))->toBe(0);
    $unacknowledged = false;
    $this->travel(61)->seconds();
    expect(app(OutboxDispatcher::class)->dispatchOperation($operation->id))->toBe(2)
        ->and(DB::table('jobs')->count())->toBe(4);
    for ($i = 0; $i < 4; $i++) {
        app('queue.worker')->runNextJob('database', 'mcp-effects', new WorkerOptions(sleep: 0, maxTries: 1));
    }
    expect($executor->calls)->toBe(2)
        ->and(DB::table('mcp_test_provider_effects')->count())->toBe(2)
        ->and($operation->effects()->where('state', 'accepted')->count())->toBe(2)
        ->and(DB::table('jobs')->count())->toBe(0);
});

it('stores only detached fixed failures through the actual worker command and default Handler', function () {
    Queue::swap($this->realQueue);
    ini_set('zend.exception_ignore_args', '0');
    app()->bind(OutboxWorker::class, function (): never {
        Log::channel('mcp_queue_privacy')->error('queue-resolution-private-sentinel');
        throw new RuntimeException('queue-resolution-private-sentinel');
    });
    $failure = null;
    Event::listen(JobFailed::class, function (JobFailed $event) use (&$failure): void {
        $failure = $event->exception;
    });
    app(McpPrivateQueueDispatch::class)->dispatch((string) Str::uuid());
    Artisan::call('queue:work', [
        'connection' => 'database', '--once' => true, '--queue' => 'mcp-effects',
        '--sleep' => 0, '--tries' => 1, '--quiet' => true,
    ]);
    expect($failure)->toBeInstanceOf(McpPrivateExecutionFailure::class);
    mcpQueueAssertSafeFailure($failure);
    $failed = DB::table('failed_jobs')->first();
    expect($failed)->not->toBeNull()
        ->and($failed->exception)->toContain('MCP execution failed.')
        ->not->toContain('private-sentinel', 'OutboxWorker Object', 'Application Object')
        ->and($failed->payload)->not->toContain('private-sentinel')
        ->and(DB::table('jobs')->count())->toBe(0)
        ->and(Artisan::output())->not->toContain('private-sentinel')
        ->and(ini_get('zend.exception_ignore_args'))->toBe('0')
        ->and(McpPrivateExecution::currentEvent())->toBeNull();
    foreach (['mcp_queue_privacy', 'exceptions'] as $channel) {
        $records = Log::channel($channel)->getLogger()->getHandlers()[0]->getRecords();
        expect($records)->not->toBeEmpty();
        foreach ($records as $record) {
            expect(json_encode($record->toArray(), JSON_THROW_ON_ERROR))->not->toContain('private-sentinel');
        }
    }
});

it('does not persist interrupted provider arguments when Laravel fails a timed-out job without unwinding it', function (bool $active) {
    Queue::swap($this->realQueue);
    ini_set('zend.exception_ignore_args', '0');
    Artisan::call('queue:work', [
        'connection' => 'database', '--once' => true, '--queue' => 'mcp-effects',
        '--sleep' => 0, '--tries' => 1, '--quiet' => true,
    ]);
    app(McpPrivateQueueDispatch::class)->dispatch((string) Str::uuid());
    $job = Queue::connection('database')->pop('mcp-effects');
    $failure = null;
    Event::listen(JobFailed::class, function (JobFailed $event) use (&$failure): void {
        $failure = $event->exception;
    });
    $fail = function () use ($job): void {
        // Exercise Laravel's timeout failure path without sending a process-killing signal.
        $job->fail(mcpQueueInterruptedProviderTimeout($job, 'queue-timeout-private-sentinel'));
    };
    if ($active) {
        app(McpPrivateExecution::class)->run($fail);
    } else {
        $fail();
    }
    $failed = DB::table('failed_jobs')->first();
    expect($failed)->not->toBeNull()
        ->and(str_contains($failed->exception, 'queue-timeout'))->toBeFalse()
        ->and($failed->payload)->not->toContain('private-sentinel')
        ->and($failure)->toBeInstanceOf(McpPrivateExecutionFailure::class);
    mcpQueueAssertSafeFailure($failure);
})->with([false, true]);

it('refuses unsafe legacy failed-job bodies without clearing their durable send uncertainty', function (string $mutation) {
    $fixture = McpOperations::fixture();
    $started = McpOperations::start($fixture);
    McpOperations::approve($fixture, $started)->assertOk();
    $effect = McpOperations::operation($started)->effects()->first();
    $worker = app(OutboxWorker::class);
    $claim = $worker->claim($effect->id);
    $worker->beginSend($claim);
    Queue::swap($this->realQueue);
    app()->instance('request', Request::create('/ordinary'));
    Artisan::call('queue:work', [
        'connection' => 'database', '--once' => true, '--queue' => 'mcp-effects',
        '--sleep' => 0, '--tries' => 1, '--quiet' => true,
    ]);
    app(McpPrivateQueueDispatch::class)->dispatch($effect->id);
    $row = DB::table('jobs')->first();
    $payload = json_decode($row->payload, associative: true, flags: JSON_THROW_ON_ERROR);
    if ($mutation === 'context') {
        $payload['illuminate:log:context'] = ['hidden' => ['legacy' => 'queue-legacy-private-sentinel']];
    } else {
        $payload['data']['command'] = str_replace($effect->id, str_repeat('z', 36), $payload['data']['command']);
    }
    DB::table('jobs')->where('id', $row->id)->update(['payload' => json_encode($payload, JSON_THROW_ON_ERROR)]);
    $job = Queue::connection('database')->pop('mcp-effects');
    $laterListener = false;
    Event::listen(JobFailed::class, function () use (&$laterListener): void {
        $laterListener = true;
    });
    $job->fail(new RuntimeException('queue-legacy-failure-private-sentinel'));
    expect($laterListener)->toBeFalse()
        ->and(DB::table('failed_jobs')->count())->toBe(0)
        ->and(DB::table('jobs')->count())->toBe(0)
        ->and($job->hasFailed())->toBeTrue()
        ->and($effect->fresh()->state)->toBe(EffectState::Sending);
    $records = Log::channel('exceptions')->getLogger()->getHandlers()[0]->getRecords();
    expect($records)->toHaveCount(1)
        ->and($records[0]->message)->toBe('MCP execution failed.')
        ->and($records[0]->context['mcp']->jsonSerialize()['exception_type'])
        ->toBe(\App\Service\Mcp\Observability\McpQueuePayloadRejected::class)
        ->and(json_encode($records[0]->toArray(), JSON_THROW_ON_ERROR))->not->toContain('private-sentinel');
    $this->travel(91)->seconds();
    $worker->recover($effect->id);
    expect($effect->fresh()->state)->toBe(EffectState::Uncertain)
        ->and(DB::table('mcp_test_provider_effects')->count())->toBe(0);
})->with(['context', 'command']);

it('preserves ordinary failed-job exceptions and payload storage', function () {
    Queue::swap($this->realQueue);
    Artisan::call('queue:work', [
        'connection' => 'database', '--once' => true, '--queue' => 'ordinary-test',
        '--sleep' => 0, '--tries' => 1, '--quiet' => true,
    ]);
    Context::add('ordinary', 'ordinary-context-control');
    Bus::dispatch(new McpOrdinaryQueueTestJob());
    $job = Queue::connection('database')->pop('ordinary-test');
    $exception = new RuntimeException('ordinary-failure-control');
    $observed = null;
    Event::listen(JobFailed::class, function (JobFailed $event) use (&$observed): void {
        $observed = $event->exception;
    });
    $job->fail($exception);
    $failed = DB::table('failed_jobs')->first();
    expect($observed)->toBe($exception)
        ->and($failed->exception)->toContain('ordinary-failure-control')
        ->and($failed->payload)->toContain('ordinary-context-control')
        ->and(McpPrivateExecution::currentEvent())->toBeNull();
});

it('keeps following ordinary jobs clean in the same worker after rejecting legacy failure storage', function () {
    Queue::swap($this->realQueue);
    Artisan::call('queue:work', [
        'connection' => 'database', '--once' => true, '--queue' => 'mcp-effects,ordinary-test',
        '--sleep' => 0, '--tries' => 1, '--quiet' => true,
    ]);
    for ($i = 0; $i < 6; $i++) {
        app(McpPrivateQueueDispatch::class)->dispatch((string) Str::uuid());
        $row = DB::table('jobs')->where('queue', 'mcp-effects')->latest('id')->first();
        $payload = json_decode($row->payload, associative: true, flags: JSON_THROW_ON_ERROR);
        $payload['illuminate:log:context'] = [
            'data' => ['legacy_visible' => serialize('queue-legacy-private-sentinel')],
            'hidden' => ['legacy_hidden' => serialize('queue-legacy-private-sentinel')],
        ];
        DB::table('jobs')->where('id', $row->id)->update(['payload' => json_encode($payload, JSON_THROW_ON_ERROR)]);
        Context::scope(function () use ($i): void {
            Context::add('ordinary_context', $i);
            Context::addHidden('ordinary_hidden', $i);
            Bus::dispatch(new McpOrdinaryQueueTestJob(observe: true));
        });
    }
    $scopeIds = [];
    $rootScopeId = null;
    SentrySdk::getCurrentHub()->configureScope(function (Scope $scope) use (&$rootScopeId): void {
        $rootScopeId = spl_object_id($scope);
    });
    Event::listen(JobProcessing::class, function () use (&$scopeIds): void {
        SentrySdk::getCurrentHub()->configureScope(function (Scope $scope) use (&$scopeIds): void {
            $scopeIds[] = WeakReference::create($scope);
        });
    });
    $worker = app('queue.worker');
    for ($i = 0; $i < 6; $i++) {
        $worker->runNextJob('database', 'mcp-effects', new WorkerOptions(sleep: 0, maxTries: 1));
        $worker->runNextJob('database', 'ordinary-test', new WorkerOptions(sleep: 0, maxTries: 1));
        expect(Context::all())->toBe(['ordinary_context' => $i])
            ->and(Context::allHidden())->toBe(['ordinary_hidden' => $i])
            ->and(McpPrivateExecution::currentEvent())->toBeNull()
            ->and(SentrySdk::getCurrentHub()->getSpan())->toBeNull();
        SentrySdk::getCurrentHub()->configureScope(function (Scope $scope) use ($rootScopeId): void {
            expect(spl_object_id($scope))->toBe($rootScopeId);
        });
        gc_collect_cycles();
        foreach ($scopeIds as $scope) {
            expect($scope->get())->toBeNull();
        }
    }
    expect(DB::table('jobs')->count())->toBe(0)
        ->and(DB::table('failed_jobs')->count())->toBe(0)
        ->and($this->eventsSent)->toHaveCount(6);
    foreach ($this->eventsSent as $event) {
        expect($event->getTransaction())->toBe(McpOrdinaryQueueTestJob::class)
            ->and($event->getTags()[McpPrivateExecution::SENTRY_TAG] ?? null)->toBeNull();
    }
    $records = Log::channel('mcp_queue_privacy')->getLogger()->getHandlers()[0]->getRecords();
    expect($records)->toHaveCount(6);
    foreach ($records as $i => $record) {
        expect($record->message)->toBe('Ordinary queue body.')
            ->and($record->context['visible'])->toBe(['ordinary_context' => $i])
            ->and($record->context['hidden'])->toBe(['ordinary_hidden' => $i])
            ->and(json_encode($record->toArray(), JSON_THROW_ON_ERROR))->not->toContain('private-sentinel');
    }
});

it('protects maintenance dependency loading and verbose console failure through the real Handler', function () {
    ini_set('zend.exception_ignore_args', '0');
    $resolved = false;
    app()->bind(OperationMaintenance::class, function () use (&$resolved): never {
        $resolved = McpPrivateExecution::currentEvent() !== null;
        Log::channel('mcp_queue_privacy')->error('queue-maintenance-private-sentinel');
        throw new RuntimeException('queue-maintenance-private-sentinel');
    });
    $output = new BufferedOutput(OutputInterface::VERBOSITY_DEBUG);
    $status = app(Kernel::class)->handle(new ArrayInput(['command' => 'mcp:operations:maintain']), $output);
    $text = $output->fetch();
    expect($resolved)->toBeTrue()->and($status)->toBe(1)
        ->and($text)->toContain('MCP execution failed.', 'Error reference:')
        ->not->toContain('private-sentinel', 'Stack trace', 'RuntimeException')
        ->and(ini_get('zend.exception_ignore_args'))->toBe('0')
        ->and(McpPrivateExecution::currentEvent())->toBeNull();
});

it('keeps maintenance successful counts and invalid-limit behavior without private output', function () {
    $this->artisan('mcp:operations:maintain', ['--limit' => '1'])
        ->expectsOutput('{"recovered":0,"expired":0,"pruned":0,"erased":0,"dispatched":0}')
        ->assertSuccessful();
    $this->artisan('mcp:operations:maintain', ['--limit' => 'queue-limit-private-sentinel'])
        ->expectsOutput('The limit must be an integer from 1 to 500.')
        ->assertExitCode(2);
    expect(McpPrivateExecution::currentEvent())->toBeNull();
});
