<?php

use App\Service\OpenAi\ConcurrentRequests;
use App\Service\OpenAi\FiberAwareHttpClient;
use GuzzleHttp\Client;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Promise\Promise;
use GuzzleHttp\Psr7\Request;
use GuzzleHttp\Psr7\Response;
use Psr\Http\Message\RequestInterface;
use Tests\Helpers\FakeNetworks;

/**
 * Stands in for the curl multi handle: every request stays in flight until the
 * loop has ticked `$ticks` times, so a test can see which requests were on the
 * wire at once.
 */
function concurrentFakeNetwork(int $ticks = 2): object
{
    return FakeNetworks::concurrent($ticks);
}

function concurrentClient(): FiberAwareHttpClient
{
    return new FiberAwareHttpClient(new Client(['handler' => HandlerStack::create(ConcurrentRequests::handler())]));
}

it('keeps every request of every task on the wire at the same time', function () {
    $network = concurrentFakeNetwork();
    $client = concurrentClient();

    $results = ConcurrentRequests::run([
        'a' => fn () => (string) $client->sendRequest(new Request('POST', 'https://example.test/a'))->getBody(),
        'b' => fn () => (string) $client->sendRequest(new Request('POST', 'https://example.test/b'))->getBody(),
        'c' => fn () => (string) $client->sendRequest(new Request('POST', 'https://example.test/c'))->getBody(),
    ], fn () => $network);

    expect($results)->toBe([
        'a' => ['value' => 'body /a', 'error' => null],
        'b' => ['value' => 'body /b', 'error' => null],
        'c' => ['value' => 'body /c', 'error' => null],
    ])
        ->and($network->maxInFlight)->toBe(3)
        ->and(array_slice($network->log, 0, 3))->toBe(['send /a', 'send /b', 'send /c']);
});

it('holds back tasks beyond the concurrency limit and starts each as another finishes', function () {
    $network = concurrentFakeNetwork();
    $client = concurrentClient();
    $tasks = [];

    foreach (['a', 'b', 'c', 'd', 'e'] as $name) {
        $tasks[$name] = fn () => (string) $client->sendRequest(new Request('POST', "https://example.test/{$name}"))->getBody();
    }

    $results = ConcurrentRequests::run($tasks, fn () => $network, concurrency: 2);

    expect(array_keys($results))->toBe(['a', 'b', 'c', 'd', 'e'])
        ->and(array_column($results, 'value'))->toBe(['body /a', 'body /b', 'body /c', 'body /d', 'body /e'])
        ->and($network->maxInFlight)->toBe(2)
        ->and(array_slice($network->log, 0, 2))->toBe(['send /a', 'send /b']);
});

it('lets a task make several requests in a row while the others wait on theirs', function () {
    $network = concurrentFakeNetwork(1);
    $client = concurrentClient();

    $results = ConcurrentRequests::run([
        'chain' => function () use ($client) {
            $first = (string) $client->sendRequest(new Request('GET', 'https://example.test/one'))->getBody();
            $second = (string) $client->sendRequest(new Request('GET', 'https://example.test/two'))->getBody();

            return [$first, $second];
        },
        'single' => fn () => (string) $client->sendRequest(new Request('GET', 'https://example.test/solo'))->getBody(),
    ], fn () => $network);

    expect($results['chain']['value'])->toBe(['body /one', 'body /two'])
        ->and($results['single']['value'])->toBe('body /solo')
        ->and($network->maxInFlight)->toBe(2);
});

it('reports one task failing without stopping the others and in the order given', function () {
    $network = concurrentFakeNetwork();
    $client = concurrentClient();

    $results = ConcurrentRequests::run([
        2 => fn () => (string) $client->sendRequest(new Request('GET', 'https://example.test/late'))->getBody(),
        0 => fn () => $client->sendRequest(new Request('GET', 'https://example.test/fail')),
        1 => fn () => throw new LogicException('before any request'),
    ], fn () => $network);

    expect(array_keys($results))->toBe([2, 0, 1])
        ->and($results[2])->toBe(['value' => 'body /late', 'error' => null])
        ->and($results[0]['error'])->toBeInstanceOf(RuntimeException::class)
        ->and($results[0]['error']->getMessage())->toBe('failed /fail')
        ->and($results[1]['error'])->toBeInstanceOf(LogicException::class);
});

it('runs a single task, and tasks nested inside a running task, inline', function () {
    $network = concurrentFakeNetwork();
    $client = concurrentClient();

    expect(ConcurrentRequests::run(['only' => fn () => ConcurrentRequests::inTask()]))
        ->toBe(['only' => ['value' => false, 'error' => null]]);

    $results = ConcurrentRequests::run([
        'outer' => fn () => ConcurrentRequests::run([
            'x' => fn () => (string) $client->sendRequest(new Request('GET', 'https://example.test/x'))->getBody(),
            'y' => fn () => (string) $client->sendRequest(new Request('GET', 'https://example.test/y'))->getBody(),
        ]),
        'other' => fn () => (string) $client->sendRequest(new Request('GET', 'https://example.test/z'))->getBody(),
    ], fn () => $network);

    expect($results['outer']['value'])->toBe([
        'x' => ['value' => 'body /x', 'error' => null],
        'y' => ['value' => 'body /y', 'error' => null],
    ])->and($results['other']['value'])->toBe('body /z');
});

it('runs tasks inline inside a destructor, where PHP cannot switch fibers', function () {
    // A job dispatched on the sync queue runs in PendingDispatch::__destruct().
    $results = null;
    $probe = new class ($results) {
        public function __construct(private mixed &$results)
        {
        }

        public function __destruct()
        {
            $this->results = ConcurrentRequests::run([
                'a' => fn () => ConcurrentRequests::inTask() ? 'in a fiber' : 'inline',
                'b' => fn () => 'second',
            ]);
        }
    };
    unset($probe);

    expect($results)->toBe([
        'a' => ['value' => 'inline', 'error' => null],
        'b' => ['value' => 'second', 'error' => null],
    ]);
});

it('sleeps a task without holding up the others', function () {
    $network = concurrentFakeNetwork(1);
    $client = concurrentClient();
    $order = [];

    ConcurrentRequests::run([
        'sleeper' => function () use (&$order) {
            ConcurrentRequests::sleep(150);
            $order[] = 'sleeper';
        },
        'worker' => function () use ($client, &$order) {
            $client->sendRequest(new Request('GET', 'https://example.test/w'));
            $order[] = 'worker';
        },
    ], fn () => $network);

    expect($order)->toBe(['worker', 'sleeper']);
});

it('falls back to blocking when a task waits on something the loop does not drive', function () {
    $results = ConcurrentRequests::run([
        'a' => function () {
            $promise = new Promise(function () use (&$promise) {
                $promise->resolve('settled by its own wait');
            });

            return ConcurrentRequests::await($promise);
        },
        'b' => fn () => 'plain',
    ], fn () => concurrentFakeNetwork());

    expect($results['a']['value'])->toBe('settled by its own wait')
        ->and($results['b']['value'])->toBe('plain');
});

it('sends synchronously and outside any task exactly as Guzzle does', function () {
    $sent = [];
    $client = new FiberAwareHttpClient(new Client(['handler' => HandlerStack::create(function (RequestInterface $request, array $options) use (&$sent) {
        $sent[] = $options['synchronous'] ?? false;

        return new \GuzzleHttp\Promise\FulfilledPromise(new Response(204));
    })]));

    expect($client->sendRequest(new Request('GET', 'https://example.test/'))->getStatusCode())->toBe(204)
        ->and($sent)->toBe([true])
        ->and(ConcurrentRequests::inTask())->toBeFalse();
});

/** The fake network, where a path ending in /hang never answers unless cancelled; cancellations are logged. */
function hangingFakeNetwork(int $ticks = 1): object
{
    return FakeNetworks::hanging($ticks);
}

it('stops at the first task to return, and cancels what the others have on the wire', function () {
    $network = hangingFakeNetwork();
    $client = concurrentClient();

    $race = ConcurrentRequests::first([
        'slow' => fn () => (string) $client->sendRequest(new Request('POST', 'https://example.test/hang'))->getBody(),
        'fast' => fn () => (string) $client->sendRequest(new Request('POST', 'https://example.test/fast'))->getBody(),
    ], handlerFactory: fn () => $network);

    expect($race)->toBe(['key' => 'fast', 'value' => 'body /fast', 'errors' => []])
        ->and($network->log)->toBe(['send /hang', 'send /fast', 'done /fast', 'cancel /hang']);
});

it('never starts a request a task was still waiting to send when another returned', function () {
    $network = hangingFakeNetwork();
    $client = concurrentClient();

    $race = ConcurrentRequests::first([
        'first' => fn () => (string) $client->sendRequest(new Request('POST', 'https://example.test/first'))->getBody(),
        'later' => function () use ($client) {
            ConcurrentRequests::sleep(2_000);

            return (string) $client->sendRequest(new Request('POST', 'https://example.test/later'))->getBody();
        },
    ], handlerFactory: fn () => $network);

    expect($race['key'])->toBe('first')
        ->and($network->log)->toBe(['send /first', 'done /first']);
});

it('waits for another when one fails, says every failure when all do, and stops at a failure said to be final', function () {
    $client = concurrentClient();

    $network = hangingFakeNetwork();
    $race = ConcurrentRequests::first([
        'a' => fn () => $client->sendRequest(new Request('POST', 'https://example.test/fail')),
        'b' => function () use ($client) {
            ConcurrentRequests::sleep(50);

            return (string) $client->sendRequest(new Request('POST', 'https://example.test/b'))->getBody();
        },
    ], handlerFactory: fn () => $network);
    expect($race)->toMatchArray(['key' => 'b', 'value' => 'body /b'])
        ->and($race['errors'])->toHaveKey('a');

    $race = ConcurrentRequests::first([
        'a' => fn () => throw new RuntimeException('one'),
        'b' => fn () => throw new LogicException('two'),
    ], handlerFactory: fn () => hangingFakeNetwork());
    expect($race['key'])->toBeNull()
        ->and(array_map(fn (Throwable $error) => $error->getMessage(), $race['errors']))->toBe(['a' => 'one', 'b' => 'two']);

    $network = hangingFakeNetwork();
    $race = ConcurrentRequests::first([
        'a' => function () {
            ConcurrentRequests::sleep(20);

            throw new LogicException('final');
        },
        'b' => fn () => $client->sendRequest(new Request('POST', 'https://example.test/hang')),
    ], fn (Throwable $error, int|string $key) => $key === 'a' && $error instanceof LogicException, fn () => $network);
    expect($race['key'])->toBeNull()
        ->and(array_keys($race['errors']))->toBe(['a'])
        ->and($network->log)->toBe(['send /hang', 'cancel /hang']);
});

it('runs a race inline where tasks cannot overlap, the first to return winning', function () {
    $race = ConcurrentRequests::run([
        'outer' => fn () => ConcurrentRequests::first([
            'x' => fn () => throw new RuntimeException('x'),
            'y' => fn () => 'y',
            'z' => fn () => throw new LogicException('never run'),
        ]),
        'other' => fn () => 'other',
    ], fn () => hangingFakeNetwork());

    expect($race['outer']['value']['key'])->toBe('y')
        ->and(array_keys($race['outer']['value']['errors']))->toBe(['x'])
        ->and(ConcurrentRequests::available())->toBeTrue();
});

it('never lets a request left behind by one race count in the next: the next race sends at once and ends with its first answer', function () {
    $client = concurrentClient();

    // A race won while the other request is on the wire: that request is cancelled.
    $first = hangingFakeNetwork(2);
    ConcurrentRequests::first([
        'winner' => fn () => (string) $client->sendRequest(new Request('POST', 'https://example.test/a'))->getBody(),
        'loser' => fn () => (string) $client->sendRequest(new Request('POST', 'https://example.test/hang'))->getBody(),
    ], handlerFactory: fn () => $first);
    expect($first->log)->toBe(['send /a', 'send /hang', 'done /a', 'cancel /hang']);

    // The next race, in the same process: its first request is driven from the start, and the race
    // ends with it, long before the other would have been sent.
    $second = hangingFakeNetwork(2);
    $started = microtime(true);
    $race = ConcurrentRequests::first([
        'first' => fn () => (string) $client->sendRequest(new Request('POST', 'https://example.test/b'))->getBody(),
        'hedge' => function () use ($client) {
            ConcurrentRequests::sleep(2_000);

            return (string) $client->sendRequest(new Request('POST', 'https://example.test/hang'))->getBody();
        },
    ], handlerFactory: fn () => $second);

    // Half the hedge's wait: room for a busy CI runner, and still far short of a race that waited for it.
    expect($race)->toBe(['key' => 'first', 'value' => 'body /b', 'errors' => []])
        ->and(microtime(true) - $started)->toBeLessThan(1.0)
        ->and($second->log)->toBe(['send /b', 'done /b']);

    // And a run() after them counts only its own.
    $third = concurrentFakeNetwork();
    $results = ConcurrentRequests::run([
        'x' => fn () => (string) $client->sendRequest(new Request('GET', 'https://example.test/x'))->getBody(),
        'y' => fn () => (string) $client->sendRequest(new Request('GET', 'https://example.test/y'))->getBody(),
    ], fn () => $third);
    expect(array_column($results, 'value'))->toBe(['body /x', 'body /y'])
        ->and($third->maxInFlight)->toBe(2);
});

it('settles a response already there at once, never after a task that is asleep', function () {
    // A handler that answers at once, through middleware: its promise waits only on its callbacks.
    $stack = HandlerStack::create(fn (RequestInterface $request, array $options) => \GuzzleHttp\Promise\Create::promiseFor(new Response(200, [], 'already here')));
    $stack->push(\GuzzleHttp\Middleware::mapResponse(fn ($response) => $response));
    $client = new FiberAwareHttpClient(new Client(['handler' => $stack]));
    $hedged = false;
    $started = microtime(true);

    $race = ConcurrentRequests::first([
        'first' => fn () => (string) $client->sendRequest(new Request('POST', 'https://example.test/a'))->getBody(),
        'hedge' => function () use (&$hedged) {
            ConcurrentRequests::sleep(1_000);
            $hedged = true;

            return 'sent';
        },
    ], handlerFactory: fn () => hangingFakeNetwork());

    // Half the hedge's wait, as above.
    expect($race)->toBe(['key' => 'first', 'value' => 'already here', 'errors' => []])
        ->and($hedged)->toBeFalse()
        ->and(microtime(true) - $started)->toBeLessThan(0.5);
});
