<?php

namespace App\Service\OpenAi;

use App\Service\AI\Usage\AiUsageMeter;
use Fiber;
use FiberError;
use GuzzleHttp\Handler\CurlMultiHandler;
use GuzzleHttp\Promise\Create;
use GuzzleHttp\Promise\Is;
use GuzzleHttp\Promise\PromiseInterface;
use GuzzleHttp\Promise\Utils as PromiseUtils;
use GuzzleHttp\RequestOptions;
use GuzzleHttp\Utils;
use Psr\Http\Message\RequestInterface;
use Throwable;

/**
 * Runs several blocking OpenAI calls at the same time, inside one PHP process.
 *
 * A long document is transcribed in parts, and each part is a completion that
 * takes a minute or more of the provider's time. Run one after another, a
 * twenty-page form spends ten minutes on the wire and outlives every timeout
 * between the author and the answer; run together, it takes about as long as
 * its slowest part.
 *
 * Each task is ordinary synchronous code - a Prompt, a GptCompleter, the SDK -
 * running in its own Fiber. When it reaches the network, FiberAwareHttpClient
 * hands the request to one curl multi handle shared by every task and suspends
 * the fiber instead of blocking the process. This loop drives the handle and
 * resumes whichever task's response has arrived. Nothing above the HTTP client
 * needs to know it is not alone.
 *
 * Outside `run()` nothing changes: requests are sent synchronously, exactly as
 * they were before this class existed.
 */
final class ConcurrentRequests
{
    /**
     * How long one pass may wait on the sockets for something to happen.
     *
     * Short enough that a task sleeping out a retry backoff is woken close to
     * on time while other transfers are still in flight.
     */
    private const SELECT_TIMEOUT_SECONDS = 0.2;

    /**
     * Resume signal telling an awaiting task to stop yielding and block.
     *
     * Used only when nothing the loop drives is in flight any more, so the
     * promise a task is waiting on can only be settled by its own wait().
     */
    private const BLOCK = 'block';

    /** The multi handle every task's requests are sent through, while run() is active. */
    private static ?object $shared = null;

    /** @var array<int, true> Fibers started by the active run(), by object id. */
    private static array $taskFibers = [];

    /** @var array<int, float> When each sleeping task wants to be resumed, by fiber id. */
    private static array $sleepers = [];

    /** Requests handed to the shared handle that have not settled yet. */
    private static int $inFlight = 0;

    /**
     * Which run() or first() is active. A request first() left behind is
     * cancelled, and the callback that settles it waits in Guzzle's global
     * task queue for whatever runs that queue next - often the next run()
     * or first() in the same worker. Counted there, it would leave that one
     * thinking nothing is in flight: it would stop driving its own requests
     * and block on another. So a request counts only in its own.
     */
    private static int $generation = 0;

    /** @var array<int, list<PromiseInterface>> Each task's requests on the shared handle, by fiber id, to cancel one left behind. */
    private static array $requests = [];

    /**
     * Run every task to completion, concurrently where they wait on the network.
     *
     * One task's failure does not stop the others: each key of the result holds
     * either the task's return value or the exception it threw, in the order the
     * tasks were given. A single task, or a call made from inside a task that is
     * already running concurrently, runs inline - there is nothing to overlap it
     * with, or the outer loop is already overlapping it. So does a call made
     * where PHP forbids switching fibers - inside a destructor, which is where
     * a job dispatched on the sync queue runs - since every task would fail.
     *
     * @param  array<array-key, callable(): mixed>  $tasks
     * @param  (callable(): object)|null  $handlerFactory  builds the shared handler; the default is a curl multi handle.
     *                                                     Anything with __invoke(request, options) and tick() will do.
     * @param  int  $concurrency  the most tasks running at once; the rest start, in order, as others finish
     * @return array<array-key, array{value: mixed, error: ?Throwable}>
     */
    public static function run(array $tasks, ?callable $handlerFactory = null, int $concurrency = PHP_INT_MAX): array
    {
        if (count($tasks) <= 1 || ! self::available()) {
            return self::runInline($tasks);
        }

        return self::driving($handlerFactory, static fn () => self::drive($tasks, max(1, $concurrency)));
    }

    /**
     * Run tasks at the same time and stop at the first to return: its key and
     * value, every other task left where it is - a request it has in flight
     * cancelled, a task still sleeping never woken. When every task throws,
     * or one throws what `$final` says no other task can mend, the errors so
     * far, by key, in the order given.
     *
     * Where tasks cannot overlap (see run()), they run one after another and
     * the first to return wins.
     *
     * @param  array<array-key, callable(): mixed>  $tasks
     * @param  (callable(Throwable, array-key): bool)|null  $final  an error (and the task that threw it) that ends the wait for the others
     * @param  (callable(): object)|null  $handlerFactory  as for run()
     * @return array{key: array-key|null, value: mixed, errors: array<array-key, Throwable>}
     */
    public static function first(array $tasks, ?callable $final = null, ?callable $handlerFactory = null): array
    {
        $results = count($tasks) <= 1 || ! self::available()
            ? self::firstInline($tasks, $final)
            : self::driving($handlerFactory, static fn () => self::drive($tasks, PHP_INT_MAX, $final ?? static fn (Throwable $error, int|string $key): bool => false));

        $errors = [];
        foreach ($results as $key => $result) {
            if ($result['error'] === null) {
                return ['key' => $key, 'value' => $result['value'], 'errors' => $errors];
            }
            $errors[$key] = $result['error'];
        }

        return ['key' => null, 'value' => null, 'errors' => $errors];
    }

    /** Whether tasks can overlap here: not inside a running task, and where PHP lets fibers switch. */
    public static function available(): bool
    {
        return self::$shared === null && self::canSwitchFibers();
    }

    /**
     * @template T
     *
     * @param  (callable(): object)|null  $handlerFactory
     * @param  callable(): T  $drive
     * @return T
     */
    private static function driving(?callable $handlerFactory, callable $drive): mixed
    {
        self::$shared = $handlerFactory !== null
            ? $handlerFactory()
            : new CurlMultiHandler(['select_timeout' => self::SELECT_TIMEOUT_SECONDS]);
        self::$inFlight = 0;
        self::$generation++;

        try {
            return $drive();
        } finally {
            self::$shared = null;
            self::$taskFibers = [];
            self::$sleepers = [];
            self::$requests = [];
            self::$inFlight = 0;
            // The usage log's rows for the tasks' calls - a race's losers
            // included, kept as their fibers were unwound when drive()
            // returned - are written now, outside every fiber, so a job
            // stopped later cannot take them with it. Never throws.
            AiUsageMeter::instance()?->flush();
        }
    }

    /**
     * The Guzzle handler a completer's stack is built on.
     *
     * Resolved per request rather than when the client is built, because a
     * completer is usually constructed before anyone knows whether it will run
     * alone or alongside others. Asynchronous sends made while run() is active
     * go through the shared multi handle; everything else - every synchronous
     * send, and every send outside run() - goes to Guzzle's own default.
     */
    public static function handler(): callable
    {
        $fallback = null;

        return static function (RequestInterface $request, array $options) use (&$fallback): PromiseInterface {
            $shared = self::$shared;

            if ($shared !== null && empty($options[RequestOptions::SYNCHRONOUS]) && empty($options[RequestOptions::STREAM])) {
                $promise = $shared($request, $options);
                self::$inFlight++;
                $generation = self::$generation;
                $fiber = Fiber::getCurrent();
                if ($fiber !== null) {
                    self::$requests[spl_object_id($fiber)][] = $promise;
                }

                return $promise->then(
                    static function ($response) use ($generation) {
                        if ($generation === self::$generation) {
                            self::$inFlight--;
                        }

                        return $response;
                    },
                    static function ($reason) use ($generation) {
                        if ($generation === self::$generation) {
                            self::$inFlight--;
                        }

                        return Create::rejectionFor($reason);
                    },
                );
            }

            $fallback ??= Utils::chooseHandler();

            return $fallback($request, $options);
        };
    }

    /** Is the calling code a task of an active run(), able to yield while it waits? */
    public static function inTask(): bool
    {
        if (self::$shared === null) {
            return false;
        }

        $fiber = Fiber::getCurrent();

        return $fiber !== null && isset(self::$taskFibers[spl_object_id($fiber)]);
    }

    /**
     * Wait for a promise, letting the other tasks run meanwhile.
     *
     * Must be called from inside a task (see inTask()).
     */
    public static function await(PromiseInterface $promise): mixed
    {
        while (Is::pending($promise)) {
            if (Fiber::suspend() === self::BLOCK) {
                break;
            }
        }

        return $promise->wait();
    }

    /**
     * Pause the calling task without stalling the others.
     *
     * Outside a task this is a plain sleep, which is what every caller did
     * before - so a retry backoff can call it unconditionally.
     */
    public static function sleep(int $milliseconds): void
    {
        if ($milliseconds <= 0) {
            return;
        }

        if (! self::inTask()) {
            usleep($milliseconds * 1000);

            return;
        }

        $fiberId = spl_object_id(Fiber::getCurrent());
        $until = microtime(true) + $milliseconds / 1000;

        try {
            while (microtime(true) < $until) {
                self::$sleepers[$fiberId] = $until;
                Fiber::suspend();
            }
        } finally {
            unset(self::$sleepers[$fiberId]);
        }
    }

    /** PHP refuses to start or resume a fiber while a destructor is running. */
    private static function canSwitchFibers(): bool
    {
        try {
            (new Fiber(static fn () => null))->start();

            return true;
        } catch (FiberError) {
            return false;
        }
    }

    /**
     * @param  array<array-key, callable(): mixed>  $tasks
     * @return array<array-key, array{value: mixed, error: ?Throwable}>
     */
    private static function runInline(array $tasks): array
    {
        $results = [];

        foreach ($tasks as $key => $task) {
            try {
                $results[$key] = ['value' => $task(), 'error' => null];
            } catch (Throwable $exception) {
                $results[$key] = ['value' => null, 'error' => $exception];
            }
        }

        return $results;
    }

    /**
     * The tasks one after another, until one returns or throws what `$final`
     * says ends the wait.
     *
     * @param  array<array-key, callable(): mixed>  $tasks
     * @param  (callable(Throwable, array-key): bool)|null  $final
     * @return array<array-key, array{value: mixed, error: ?Throwable}>
     */
    private static function firstInline(array $tasks, ?callable $final): array
    {
        $results = [];

        foreach ($tasks as $key => $task) {
            try {
                $results[$key] = ['value' => $task(), 'error' => null];

                return $results;
            } catch (Throwable $exception) {
                $results[$key] = ['value' => null, 'error' => $exception];
                if ($final !== null && $final($exception, $key)) {
                    return $results;
                }
            }
        }

        return $results;
    }

    /**
     * @param  array<array-key, callable(): mixed>  $tasks
     * @param  (callable(Throwable, array-key): bool)|null  $first  set: stop at the first task to return, or to throw what this says is final
     * @return array<array-key, array{value: mixed, error: ?Throwable}>
     */
    private static function drive(array $tasks, int $concurrency, ?callable $first = null): array
    {
        $results = [];
        $fibers = [];
        $waiting = $tasks;

        $startMore = static function () use (&$waiting, &$fibers, &$results, $concurrency): void {
            while ($waiting !== [] && count($fibers) - count($results) < $concurrency) {
                $key = array_key_first($waiting);
                $task = $waiting[$key];
                unset($waiting[$key]);

                $fiber = new Fiber(static fn () => $task());
                self::$taskFibers[spl_object_id($fiber)] = true;
                $fibers[$key] = $fiber;
                self::step($fiber, $key, $results, static fn () => $fiber->start());
            }
        };

        $startMore();

        while (count($results) < count($tasks)) {
            if ($first !== null && self::settled($results, $first)) {
                // The others are left behind: what they have on the wire is cancelled.
                foreach ($fibers as $key => $fiber) {
                    if (! isset($results[$key])) {
                        foreach (self::$requests[spl_object_id($fiber)] ?? [] as $request) {
                            $request->cancel();
                        }
                    }
                }

                return array_replace(array_intersect_key($tasks, $results), $results);
            }

            if (self::$inFlight > 0) {
                self::$shared->tick();
            } elseif (self::$sleepers !== [] && PromiseUtils::queue()->isEmpty()) {
                // Nothing on the wire, a task asleep: wait for it, unless a promise
                // only waits on its callbacks (a response already there, handed back
                // through middleware) - those are run below at once.
                $wait = min(self::$sleepers) - microtime(true);
                if ($wait > 0) {
                    usleep((int) min(self::SELECT_TIMEOUT_SECONDS * 1_000_000, $wait * 1_000_000));
                }
            }

            PromiseUtils::queue()->run();

            foreach ($fibers as $key => $fiber) {
                if (! isset($results[$key])) {
                    self::step($fiber, $key, $results, static fn () => $fiber->resume());
                }
            }

            $startMore();

            if (count($results) < count($fibers) && self::$inFlight === 0 && self::$sleepers === []) {
                // Every remaining task is waiting on something this loop does
                // not drive. Let each settle it the only way it can.
                foreach ($fibers as $key => $fiber) {
                    if (! isset($results[$key])) {
                        self::step($fiber, $key, $results, static fn () => $fiber->resume(self::BLOCK));
                    }
                }
            }
        }

        $ordered = [];
        foreach (array_keys($tasks) as $key) {
            $ordered[$key] = $results[$key];
        }

        return $ordered;
    }

    /**
     * Whether a race is over: a task returned, or threw an error that ends it.
     *
     * @param  array<array-key, array{value: mixed, error: ?Throwable}>  $results
     * @param  callable(Throwable, array-key): bool  $final
     */
    private static function settled(array $results, callable $final): bool
    {
        foreach ($results as $key => $result) {
            if ($result['error'] === null || $final($result['error'], $key)) {
                return true;
            }
        }

        return false;
    }

    /**
     * Advance one task and record its outcome if that finished it.
     *
     * @param  array<array-key, array{value: mixed, error: ?Throwable}>  $results
     */
    private static function step(Fiber $fiber, int|string $key, array &$results, callable $advance): void
    {
        try {
            $advance();

            if ($fiber->isTerminated()) {
                $results[$key] = ['value' => $fiber->getReturn(), 'error' => null];
            }
        } catch (Throwable $exception) {
            $results[$key] = ['value' => null, 'error' => $exception];
        }

        if (isset($results[$key])) {
            unset(self::$taskFibers[spl_object_id($fiber)], self::$sleepers[spl_object_id($fiber)]);
        }
    }
}
