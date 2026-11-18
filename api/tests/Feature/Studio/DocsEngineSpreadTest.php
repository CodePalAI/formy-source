<?php

use App\Service\Studio\Engine\DocsEngineClient;
use App\Service\Studio\Engine\EngineAddresses;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;

/*
 * Several docs engines behind one Cloud Map name: each call goes to one
 * picked at random, and a retry after a refused connection or a 502/503 goes
 * to another. With one engine, or off ECS, calls go out exactly as before.
 */

/** @param  list<string>  ...$answers  what each lookup returns; the last one repeats */
function spreadAddresses(array ...$answers): EngineAddresses
{
    $fake = new class($answers) extends EngineAddresses
    {
        /** @var list<string> */
        public array $asked = [];

        /** @param  list<list<string>>  $answers */
        public function __construct(private array $answers) {}

        public function resolve(string $host): array
        {
            $this->asked[] = $host;

            return count($this->answers) > 1 ? array_shift($this->answers) : $this->answers[0];
        }
    };
    app()->instance(EngineAddresses::class, $fake);

    return $fake;
}

/**
 * Answers every call with the given responses in turn (the last repeats) and
 * records where each attempt was pinned: an address, or null when unpinned.
 *
 * @param  list<callable(Request): mixed>  $answers
 * @return ArrayObject<int, string|null>
 */
function spreadEngine(array $answers = []): ArrayObject
{
    $pins = new ArrayObject;
    Http::fake(function (Request $request, array $options) use ($pins, &$answers) {
        $pin = $options['curl'][CURLOPT_CONNECT_TO][0] ?? null;
        $pins[] = $pin === null ? null : explode(':', $pin)[2];
        $answer = count($answers) > 1 ? array_shift($answers) : ($answers[0] ?? null);

        return $answer !== null ? $answer($request) : Http::response(['status' => 'ok', 'engine_version' => '0.6.0'], 200);
    });

    return $pins;
}

beforeEach(function () {
    config([
        'services.docs_engine.url' => 'http://docs.formy.local:8080',
        'services.docs_engine.retries' => 2,
        'services.docs_engine.retry_sleep_ms' => 0,
        'studio_power.cluster' => 'formy-prod',
    ]);
});

it('goes out unpinned, without a lookup, off ECS', function () {
    config(['studio_power.cluster' => null]);
    $addresses = spreadAddresses(['10.0.1.10', '10.0.2.20']);
    $pins = spreadEngine();

    app(DocsEngineClient::class)->healthz();

    expect($pins->getArrayCopy())->toBe([null])
        ->and($addresses->asked)->toBe([]);
});

it('goes out unpinned with one engine', function () {
    $addresses = spreadAddresses(['10.0.1.10']);
    $pins = spreadEngine();

    app(DocsEngineClient::class)->healthz();

    expect($pins->getArrayCopy())->toBe([null])
        ->and($addresses->asked)->toBe(['docs.formy.local']);
});

it('pins each call to one of several engines, and spreads them', function () {
    spreadAddresses(['10.0.1.10', '10.0.2.20']);
    $pins = spreadEngine();

    foreach (range(1, 40) as $ignored) {
        app(DocsEngineClient::class)->healthz();
    }

    $used = array_count_values($pins->getArrayCopy());
    ksort($used);
    expect(array_keys($used))->toBe(['10.0.1.10', '10.0.2.20']);
});

it('keeps the URL and so the Host header, connecting to the engine it picked', function () {
    spreadAddresses(['10.0.1.10', '10.0.2.20']);
    $connect = [];
    Http::fake(function (Request $request, array $options) use (&$connect) {
        $connect[] = [$request->url(), $options['curl'][CURLOPT_CONNECT_TO] ?? null];

        return Http::response(['status' => 'ok'], 200);
    });

    app(DocsEngineClient::class)->healthz();

    expect($connect[0][0])->toBe('http://docs.formy.local:8080/healthz')
        ->and($connect[0][1])->toHaveCount(1)
        ->and($connect[0][1][0])->toMatch('/^docs\.formy\.local:8080:10\.0\.(1\.10|2\.20):8080$/');
});

it('retries a refused connection on another engine', function () {
    spreadAddresses(['10.0.1.10', '10.0.2.20']);
    $pins = spreadEngine([
        fn (Request $request) => (Http::failedConnection('cURL error 7: Failed to connect: Connection refused'))($request),
        fn () => Http::response(['status' => 'ok'], 200),
    ]);

    expect(app(DocsEngineClient::class)->healthz())->toBe(['status' => 'ok']);

    expect($pins)->toHaveCount(2)
        ->and($pins[1])->not->toBe($pins[0]);
});

it('retries a 502 or 503 on another engine', function (int $status) {
    spreadAddresses(['10.0.1.10', '10.0.2.20', '10.0.3.30']);
    $pins = spreadEngine([
        fn () => Http::response(['detail' => 'busy'], $status),
        fn () => Http::response(['status' => 'ok'], 200),
    ]);

    app(DocsEngineClient::class)->healthz();

    expect($pins)->toHaveCount(2)
        ->and($pins[1])->not->toBe($pins[0]);
})->with([502, 503]);

it('looks again before a retry, so it picks from the engines there are now', function () {
    // Between the call and its retry, the engines it knew left and another came.
    spreadAddresses(['10.0.1.10', '10.0.2.20'], ['10.0.3.30']);
    $pins = spreadEngine([
        fn (Request $request) => (Http::failedConnection('Connection refused'))($request),
        fn () => Http::response(['status' => 'ok'], 200),
    ]);

    app(DocsEngineClient::class)->healthz();

    expect($pins)->toHaveCount(2)
        ->and($pins[1])->toBe('10.0.3.30');
});

it('falls back to the addresses it had when the lookup before a retry finds none', function () {
    spreadAddresses(['10.0.1.10', '10.0.2.20'], []);
    $pins = spreadEngine([
        fn (Request $request) => (Http::failedConnection('Connection refused'))($request),
        fn () => Http::response(['status' => 'ok'], 200),
    ]);

    app(DocsEngineClient::class)->healthz();

    expect($pins)->toHaveCount(2)
        ->and($pins[1])->not->toBe($pins[0])
        ->and(in_array($pins[1], ['10.0.1.10', '10.0.2.20'], true))->toBeTrue();
});

it('does not retry a timeout, on any engine', function () {
    spreadAddresses(['10.0.1.10', '10.0.2.20']);
    $pins = spreadEngine([
        fn (Request $request) => (Http::failedConnection('cURL error 28: Operation timed out after 2000 milliseconds'))($request),
    ]);

    expect(fn () => app(DocsEngineClient::class)->healthz())->toThrow(\App\Service\Studio\Engine\DocsEngineException::class);

    expect($pins)->toHaveCount(1);
});

it('resolves real names and refuses IP literals', function () {
    $addresses = new EngineAddresses;

    expect($addresses->resolve('10.0.1.10'))->toBe([])
        ->and($addresses->resolve(''))->toBe([])
        ->and($addresses->resolve('localhost'))->toContain('127.0.0.1');
});
