<?php

namespace Tests\Helpers;

use GuzzleHttp\Promise\Promise;
use GuzzleHttp\Promise\PromiseInterface;
use GuzzleHttp\Psr7\Response;
use Psr\Http\Message\RequestInterface;
use Psr\Http\Message\ResponseInterface;
use RuntimeException;
use Throwable;

/**
 * Stand-ins for the curl multi handle ConcurrentRequests drives: anything with
 * __invoke(request, options) and tick(), handed to run() or first() as the
 * handler factory. Shared by the ConcurrentRequests unit tests and the usage
 * log's tests of the same races.
 */
final class FakeNetworks
{
    /**
     * Every request stays in flight until the loop has ticked `$ticks` times,
     * so a test can see which requests were on the wire at once.
     */
    public static function concurrent(int $ticks = 2): object
    {
        return new class ($ticks) {
            public array $pending = [];

            public int $maxInFlight = 0;

            public array $log = [];

            public function __construct(private int $ticks)
            {
            }

            public function __invoke(RequestInterface $request, array $options): PromiseInterface
            {
                $promise = new Promise();
                $this->pending[] = ['promise' => $promise, 'request' => $request, 'left' => $this->ticks];
                $this->maxInFlight = max($this->maxInFlight, count($this->pending));
                $this->log[] = 'send ' . $request->getUri()->getPath();

                return $promise;
            }

            public function tick(): void
            {
                foreach ($this->pending as $index => &$entry) {
                    if (--$entry['left'] > 0) {
                        continue;
                    }

                    $path = $entry['request']->getUri()->getPath();
                    $this->log[] = 'done ' . $path;
                    str_ends_with($path, '/fail')
                        ? $entry['promise']->reject(new RuntimeException("failed {$path}"))
                        : $entry['promise']->resolve(new Response(200, [], "body {$path}"));
                    unset($this->pending[$index]);
                }
                unset($entry);
            }
        };
    }

    /**
     * A request whose path ends in /hang never answers unless cancelled, and
     * cancellations are logged. Given `$respond`, it decides instead, once a
     * request has been in flight `$ticks` ticks: the response, a failure to
     * reject it with, or null to keep it hanging for now.
     *
     * @param  (callable(RequestInterface): (ResponseInterface|Throwable|null))|null  $respond
     */
    public static function hanging(int $ticks = 1, ?callable $respond = null): object
    {
        return new class ($ticks, $respond) {
            public array $pending = [];

            public array $log = [];

            /** @var callable|null */
            private $respond;

            public function __construct(private int $ticks, ?callable $respond)
            {
                $this->respond = $respond;
            }

            public function __invoke(RequestInterface $request, array $options): PromiseInterface
            {
                $path = $request->getUri()->getPath();
                $promise = new Promise(null, function () use ($path) {
                    $this->log[] = 'cancel ' . $path;
                });
                $this->pending[] = ['promise' => $promise, 'request' => $request, 'path' => $path, 'left' => $this->ticks];
                $this->log[] = 'send ' . $path;

                return $promise;
            }

            public function tick(): void
            {
                usleep(1000);
                foreach ($this->pending as $index => &$entry) {
                    if (str_ends_with($entry['path'], '/hang') || --$entry['left'] > 0) {
                        continue;
                    }
                    if ($this->respond !== null) {
                        $answer = ($this->respond)($entry['request']);
                        if ($answer === null) {
                            continue;
                        }
                        $this->log[] = 'done ' . $entry['path'];
                        $answer instanceof Throwable ? $entry['promise']->reject($answer) : $entry['promise']->resolve($answer);
                        unset($this->pending[$index]);

                        continue;
                    }
                    $this->log[] = 'done ' . $entry['path'];
                    str_ends_with($entry['path'], '/fail')
                        ? $entry['promise']->reject(new RuntimeException("failed {$entry['path']}"))
                        : $entry['promise']->resolve(new Response(200, [], "body {$entry['path']}"));
                    unset($this->pending[$index]);
                }
                unset($entry);
            }
        };
    }
}
