<?php

use App\Models\AI\AiUsageEvent;
use App\Service\AI\Prompts\Form\ReadFormDocumentPrompt;
use App\Service\AI\Prompts\Studio\StudioUnderstandPrompt;
use App\Service\AI\Usage\AiUsageMeter;
use App\Service\OpenAi\ConcurrentRequests;
use App\Service\OpenAi\GptCompleter;
use App\Service\Studio\StudioChat;
use App\Service\Studio\StudioCompleterFactory;
use GuzzleHttp\Exception\ConnectException;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Psr7\Request;
use GuzzleHttp\Psr7\Response;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Queue\Events\JobFailed;
use Illuminate\Queue\Events\JobTimedOut;
use Illuminate\Queue\Jobs\SyncJob;
use Illuminate\Queue\TimeoutExceededException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Psr\Http\Message\RequestInterface;
use Tests\Helpers\FakeNetworks;
use Tests\Helpers\StudioFakes;

/*
 * The chat's hedged understanding, as StudioChat::hedged() runs it: when the
 * model has not answered `after` seconds in, the same request goes out again
 * on a fresh connection, the first answer wins and the other request is
 * cancelled. Both legs travel over ConcurrentRequests' shared handle - here
 * the FakeNetworks stand-in - with the real prompt, the real Studio
 * completers and the real usage meter.
 *
 * Each leg that reached the provider leaves exactly one row. The race itself
 * does no database work: it settles at the first answer, and its rows are
 * written once it is over, outside every fiber. A job its timeout stops in
 * the middle of one writes what it had kept before the worker kills it.
 */

beforeEach(function () {
    config(['services.openai.api_key' => 'test-key']);
});

/**
 * The provider: each request, in the order sent, answers its scripted
 * outcome (a response, or a failure) once it has been on the wire that many
 * seconds; a null outcome never answers.
 *
 * @param  list<array{0: float, 1: Response|Throwable|null}>  $legs
 */
function hedgeProvider(array $legs): object
{
    $sent = new SplObjectStorage();

    return FakeNetworks::hanging(1, function (RequestInterface $request) use ($legs, $sent): Response|Throwable|null {
        if (! $sent->contains($request)) {
            $sent[$request] = ['leg' => count($sent), 'at' => microtime(true)];
        }
        ['leg' => $leg, 'at' => $at] = $sent[$request];
        [$seconds, $outcome] = $legs[$leg] ?? [0, null];

        return $outcome !== null && microtime(true) - $at >= $seconds ? $outcome : null;
    });
}

/** The understanding the provider answers, with what it used and the request id it was sent under. */
function hedgeAnswer(string $requestId): Response
{
    return new Response(200, ['Content-Type' => 'application/json', 'x-request-id' => $requestId], json_encode([
        'id' => "chatcmpl-{$requestId}",
        'object' => 'chat.completion',
        'created' => 1,
        'model' => 'gpt-6.1-sol-2026-09-15',
        'service_tier' => 'default',
        'choices' => [[
            'index' => 0,
            'message' => ['role' => 'assistant', 'content' => json_encode(StudioFakes::understood('question'), JSON_UNESCAPED_UNICODE), 'refusal' => null],
            'finish_reason' => 'stop',
        ]],
        'usage' => [
            'prompt_tokens' => 1_000,
            'completion_tokens' => 200,
            'total_tokens' => 1_200,
            'completion_tokens_details' => ['reasoning_tokens' => 80],
        ],
    ], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));
}

/** A request that ran out of time, as cURL reports it. */
function hedgeStall(): ConnectException
{
    return new ConnectException('cURL error 28: Operation timed out', new Request('POST', 'https://api.openai.com/v1/chat/completions'), null, ['errno' => 28]);
}

/**
 * StudioChat::hedged(), step for step, over `$provider`: the understanding at
 * once, the same request again `$after` seconds in on a fresh connection, the
 * first answer winning; a first request that fails other than by stalling
 * before the second is sent ends the race.
 *
 * @return array{key: ?string, value: mixed, errors: array<string, Throwable>, sent: bool, seconds: float}
 */
function hedgedUnderstanding(object $provider, float $after): array
{
    $completers = app(StudioCompleterFactory::class);
    $prompt = new StudioUnderstandPrompt('אילו טפסים עדיין מציעים לשלוח בפקס?', [], null, []);
    $prompt->setGptCompleter($completers->make($prompt->model()));
    $second = clone $prompt;
    $sent = false;
    $started = microtime(true);

    $race = ConcurrentRequests::first([
        'first' => fn (): array => (array) $prompt->execute(),
        'second' => function () use ($second, $completers, $after, &$sent): array {
            ConcurrentRequests::sleep((int) round($after * 1000));
            $second->setGptCompleter($completers->make($second->model())->useFreshConnection());
            $sent = true;

            return (array) $second->execute();
        },
    ], function (Throwable $error, string $key) use (&$sent): bool {
        return $key === 'first' && ! $sent && ! StudioChat::stalled($error);
    }, fn () => $provider);

    return $race + ['sent' => $sent, 'seconds' => microtime(true) - $started];
}

/** A completer over a scripted transport, for a call made outside any race. */
function hedgeCompleter(array $responses): GptCompleter
{
    return new class (HandlerStack::create(new MockHandler($responses))) extends GptCompleter {
        public function __construct(private HandlerStack $stack)
        {
            parent::__construct('gpt-6.1-sol', 'test-key', 0);
        }

        protected function createHttpHandler(): HandlerStack
        {
            return $this->stack;
        }
    };
}

/** The usage log, oldest first. */
function hedgeRows(): array
{
    return AiUsageEvent::query()->orderBy('id')->get()->map(fn (AiUsageEvent $row) => $row->only([
        'operation', 'step', 'outcome', 'attempt', 'prompt_tokens', 'completion_tokens', 'provider_request_id',
    ]) + ['priced' => $row->cost_micros !== null])->all();
}

function answeredRow(string $requestId): array
{
    return [
        'operation' => 'studio', 'step' => 'StudioUnderstandPrompt', 'outcome' => AiUsageEvent::OUTCOME_OK, 'attempt' => 1,
        'prompt_tokens' => 1_000, 'completion_tokens' => 200, 'provider_request_id' => $requestId, 'priced' => true,
    ];
}

function cancelledRow(): array
{
    return [
        'operation' => 'studio', 'step' => 'StudioUnderstandPrompt', 'outcome' => AiUsageEvent::OUTCOME_CANCELLED, 'attempt' => 1,
        'prompt_tokens' => null, 'completion_tokens' => null, 'provider_request_id' => null, 'priced' => false,
    ];
}

/** A call made inside a fiber that is not a race: its row is kept, as a task's is. */
function keptInFiber(string $requestId): void
{
    (new Fiber(fn () => hedgeCompleter([hedgeAnswer($requestId)])->setPurpose(StudioUnderstandPrompt::class)
        ->completeChat([['role' => 'user', 'content' => 'kept']], 1_000)))->start();
}

/** A queued job as the worker holds it, for the events it fires. */
function hedgeQueuedJob(): SyncJob
{
    return new SyncJob(app(), json_encode([
        'uuid' => '00000000-0000-4000-8000-000000000001',
        'displayName' => 'App\Jobs\Studio\RunStudioChatTurn',
        'job' => 'Illuminate\Queue\CallQueuedHandler@call',
        'data' => ['commandName' => 'App\Jobs\Studio\RunStudioChatTurn', 'command' => ''],
    ], JSON_THROW_ON_ERROR), 'redis', 'default');
}

it('logs a call answered before the hedge went out once, and nothing for the hedge', function () {
    $race = hedgedUnderstanding($provider = hedgeProvider([[0, hedgeAnswer('req-first')]]), after: 0.3);

    expect($race)->toMatchArray(['key' => 'first', 'sent' => false])
        ->and($provider->log)->toBe(['send /v1/chat/completions', 'done /v1/chat/completions'])
        // Written as the race ended.
        ->and(hedgeRows())->toBe([answeredRow('req-first')]);
});

it('logs each leg of a hedged call once: the answer that won, and the request left behind as cancelled', function (array $legs, string $won, string $requestId) {
    $race = hedgedUnderstanding($provider = hedgeProvider($legs), after: 0.05);
    $atReturn = hedgeRows();
    app(AiUsageMeter::class)->flush();
    app(AiUsageMeter::class)->flush();

    expect($race)->toMatchArray(['key' => $won, 'sent' => true])
        ->and($race['value'])->toMatchArray(['intent' => 'question'])
        ->and($provider->log)->toContain('cancel /v1/chat/completions')
        // Never counted twice, never counted as an answer: one row each, the loser's without
        // usage or cost, both written as the race ended, and nothing more after.
        ->and($atReturn)->toBe([answeredRow($requestId), cancelledRow()])
        ->and(hedgeRows())->toBe($atReturn);
})->with([
    'the first answers after the hedge went out' => [[[0.25, hedgeAnswer('req-first')], [0, null]], 'first', 'req-first'],
    'the hedge answers first' => [[[0, null], [0, hedgeAnswer('req-second')]], 'second', 'req-second'],
]);

it('logs a leg that stalled and the hedge that then answered, each once', function () {
    $race = hedgedUnderstanding(hedgeProvider([[0.1, hedgeStall()], [0.2, hedgeAnswer('req-second')]]), after: 0.05);

    expect($race)->toMatchArray(['key' => 'second', 'sent' => true])
        ->and(array_keys($race['errors']))->toBe(['first'])
        ->and(hedgeRows())->toBe([
            array_replace(cancelledRow(), ['outcome' => AiUsageEvent::OUTCOME_TRANSPORT_ERROR]),
            answeredRow('req-second'),
        ]);
});

it('ends at once on a first answer that fails other than by stalling, before the hedge went out, with one row', function () {
    $refused = json_decode((string) hedgeAnswer('req-refused')->getBody(), true);
    $refused['choices'][0]['message']['refusal'] = 'I cannot help with that.';

    $race = hedgedUnderstanding($provider = hedgeProvider([[0, new Response(200, ['Content-Type' => 'application/json', 'x-request-id' => 'req-refused'], json_encode($refused))]]), after: 0.3);

    expect($race)->toMatchArray(['key' => null, 'sent' => false])
        ->and($provider->log)->toBe(['send /v1/chat/completions', 'done /v1/chat/completions'])
        // A refusal is billed: it keeps its tokens.
        ->and(hedgeRows())->toBe([array_replace(answeredRow('req-refused'), ['outcome' => AiUsageEvent::OUTCOME_REFUSED])]);
});

it('does no database work inside the race, and writes its rows once it is over, outside every fiber', function () {
    $provider = hedgeProvider([[0, null], [0, hedgeAnswer('req-second')]]);
    $queries = new ArrayObject();
    DB::listen(function (QueryExecuted $query) use ($queries, $provider) {
        $queries->append([
            'usage_log' => str_contains($query->sql, 'ai_usage_events'),
            'in_fiber' => Fiber::getCurrent() !== null,
            // Where the race was when the statement ran.
            'loser_cancelled' => in_array('cancel /v1/chat/completions', $provider->log, true),
        ]);
    });

    $race = hedgedUnderstanding($provider, after: 0.05);
    $atReturn = $queries->getArrayCopy();

    expect($race['key'])->toBe('second')
        // One statement in all: both rows, in one insert, under the meter's savepoint in the
        // test's transaction - once the race was over, the other leg cancelled.
        ->and($atReturn)->toBe([['usage_log' => true, 'in_fiber' => false, 'loser_cancelled' => true]])
        ->and(hedgeRows())->toBe([answeredRow('req-second'), cancelledRow()]);
});

it('settles at the winning answer: the other leg is cancelled before the usage log is touched', function () {
    // A usage log that takes two seconds to write to, and a first leg that never answers.
    $provider = hedgeProvider([[0, null], [0, hedgeAnswer('req-second')]]);
    $started = microtime(true);
    $writes = new ArrayObject();
    DB::beforeExecuting(function (string $query) use ($writes, $provider, $started) {
        if (str_contains($query, 'ai_usage_events')) {
            $writes->append(['at' => microtime(true) - $started, 'loser_cancelled' => in_array('cancel /v1/chat/completions', $provider->log, true)]);
            usleep(2_000_000);
        }
    });

    $race = hedgedUnderstanding($provider, after: 0.05);

    expect($race)->toMatchArray(['key' => 'second', 'sent' => true])
        ->and($provider->log)->toBe(['send /v1/chat/completions', 'send /v1/chat/completions', 'done /v1/chat/completions', 'cancel /v1/chat/completions'])
        // The hedge goes out at 0.05 s and answers at once: the race is decided, and the
        // request that never answers cancelled, well inside a second - never held by the
        // slow log, which is written once, after.
        ->and($writes->getArrayCopy())->toHaveCount(1)
        ->and($writes[0]['at'])->toBeLessThan(1.0)
        ->and($writes[0]['loser_cancelled'])->toBeTrue()
        // That one write is the race's last step: the answer is handed back after it.
        ->and($race['seconds'])->toBeGreaterThanOrEqual(2.0)
        ->and(AiUsageEvent::count())->toBe(2);
});

it('never lets a usage log that cannot be written, or a meter that fails as a leg unwinds, change the race or throw later', function () {
    Schema::drop('ai_usage_events');

    $race = hedgedUnderstanding(hedgeProvider([[0, null], [0, hedgeAnswer('req-second')]]), after: 0.05);

    expect($race)->toMatchArray(['key' => 'second', 'errors' => []])
        ->and($race['value'])->toMatchArray(['intent' => 'question'])
        ->and(fn () => app(AiUsageMeter::class)->flush())->not->toThrow(Throwable::class)
        ->and(fn () => app(AiUsageMeter::class)->flushBeforeExit())->not->toThrow(Throwable::class);

    // The meter's own database out of reach while both legs record: the winner as it
    // answers, the cancelled one as its fiber is unwound - and as the race ends.
    $default = config('database.default');
    config(['database.default' => 'unreachable']);

    try {
        $race = hedgedUnderstanding(hedgeProvider([[0, null], [0, hedgeAnswer('req-second')]]), after: 0.05);
    } finally {
        config(['database.default' => $default]);
    }

    expect($race)->toMatchArray(['key' => 'second', 'errors' => []])
        ->and(fn () => app(AiUsageMeter::class)->flush())->not->toThrow(Throwable::class);
});

it('leaves run() as it was: every part on the wire at once, every answer back, each part logged once as it ends', function () {
    $answered = 0;
    $provider = FakeNetworks::hanging(2, function () use (&$answered) {
        return hedgeAnswer('req-part-' . ++$answered);
    });
    $parts = [];
    foreach ([1, 2, 3] as $part) {
        $parts[$part] = fn () => (new GptCompleter('gpt-6.1-sol', 'test-key', 0))
            ->setPurpose(ReadFormDocumentPrompt::class)
            ->setJsonSchema(['type' => 'object', 'properties' => [], 'additionalProperties' => true])
            ->completeChat([['role' => 'user', 'content' => "part {$part}"]], 1_000)
            ->getArray();
    }
    $queries = new ArrayObject();
    DB::listen(function (QueryExecuted $query) use ($queries) {
        $queries->append(Fiber::getCurrent() !== null ? 'in a fiber' : 'outside');
    });

    $results = ConcurrentRequests::run($parts, fn () => $provider);

    expect(array_column($results, 'error'))->toBe([null, null, null])
        ->and(array_column(array_column($results, 'value'), 'intent'))->toBe(['question', 'question', 'question'])
        ->and(array_slice($provider->log, 0, 3))->toBe(array_fill(0, 3, 'send /v1/chat/completions'))
        // The three rows in one insert, outside the parts, as run() ended.
        ->and($queries->getArrayCopy())->toBe(['outside'])
        ->and(AiUsageEvent::query()->orderBy('provider_request_id')->pluck('outcome', 'provider_request_id')->all())
        ->toBe(['req-part-1' => 'ok', 'req-part-2' => 'ok', 'req-part-3' => 'ok']);
});

it('lets the rows of a race go with the transaction it ran in, as every studio:eval case is rolled back', function () {
    $race = fn () => hedgedUnderstanding(hedgeProvider([[0, null], [0, hedgeAnswer('req-second')]]), after: 0.05);

    DB::beginTransaction();
    $race();
    DB::rollBack();
    app(AiUsageMeter::class)->flush();
    expect(AiUsageEvent::count())->toBe(0);

    DB::beginTransaction();
    $race();
    DB::commit();
    expect(AiUsageEvent::count())->toBe(2);

    // A row still kept when a transaction opens was recorded outside it: it is never
    // written into it, nor lost with it.
    keptInFiber('req-kept');
    DB::beginTransaction();
    app(AiUsageMeter::class)->flush();
    expect(AiUsageEvent::count())->toBe(2);
    DB::rollBack();
    app(AiUsageMeter::class)->flush();
    expect(AiUsageEvent::query()->orderBy('id')->pluck('provider_request_id')->last())->toBe('req-kept')
        ->and(AiUsageEvent::count())->toBe(3);
});

it('writes a row kept in a fiber at the next call made outside one, and when the job, request or command ends', function () {
    keptInFiber('req-kept');
    expect(AiUsageEvent::count())->toBe(0);

    // The next call, outside any fiber: what was kept, then its own.
    hedgeCompleter([hedgeAnswer('req-next')])->setPurpose(StudioUnderstandPrompt::class)
        ->completeChat([['role' => 'user', 'content' => 'next']], 1_000);
    expect(AiUsageEvent::query()->orderBy('id')->pluck('provider_request_id')->all())->toBe(['req-kept', 'req-next']);

    // No call after it: the end of the queued job writes it...
    dispatch_sync(\Illuminate\Queue\CallQueuedClosure::create(static fn () => keptInFiber('req-job')));
    expect(AiUsageEvent::count())->toBe(3);

    // ...or the end of the request or command.
    keptInFiber('req-request');
    app()->terminate();
    expect(AiUsageEvent::query()->orderBy('id')->pluck('provider_request_id')->all())
        ->toBe(['req-kept', 'req-next', 'req-job', 'req-request']);
});

it('writes the rows a job kept when its timeout stops it mid-race, from inside the fiber the worker interrupts', function (Closure $stops, bool $writes) {
    // The worker's timeout handler runs wherever the job was - here, inside the task still
    // waiting while the other's answer is kept - fails the job, says it timed out, and kills
    // the process. No task resumes after it, so nothing would ever write that row.
    $answered = 0;
    $provider = FakeNetworks::hanging(1, function () use (&$answered) {
        return hedgeAnswer('req-' . ++$answered);
    });
    $seen = [];

    $results = ConcurrentRequests::run([
        'answered' => fn () => (new GptCompleter('gpt-6.1-sol', 'test-key', 0))->setPurpose(StudioUnderstandPrompt::class)
            ->completeChat([['role' => 'user', 'content' => 'answered']], 1_000)->getString(),
        'stopped' => function () use ($stops, &$seen) {
            ConcurrentRequests::sleep(100);
            // An ordinary flush waits for a moment outside the fibers...
            app(AiUsageMeter::class)->flush();
            $seen['after a flush'] = AiUsageEvent::count();
            // ...the handler, there at once.
            $stops(hedgeQueuedJob());
            $seen['after the handler'] = AiUsageEvent::count();

            return 'stopped';
        },
    ], fn () => $provider);

    expect(array_column($results, 'error'))->toBe([null, null])
        ->and($seen)->toBe(['after a flush' => 0, 'after the handler' => $writes ? 1 : 0])
        // Once, either way: what the handler wrote is not written again as the race ends.
        ->and(AiUsageEvent::query()->pluck('provider_request_id')->all())->toBe(['req-1']);
})->with([
    'its timeout fails the job' => [fn (SyncJob $job) => event(new JobFailed('redis', $job, new TimeoutExceededException('RunStudioChatTurn has timed out.'))), true],
    'the worker says it timed out' => [fn (SyncJob $job) => event(new JobTimedOut('redis', $job)), true],
    'a job failing any other way keeps the fiber rule' => [fn (SyncJob $job) => event(new JobFailed('redis', $job, new RuntimeException('down'))), false],
]);
