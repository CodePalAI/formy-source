<?php

use App\Http\Requests\SalesContactRequest;
use App\Service\Sales\SalesContactRetryGuard;
use Illuminate\Cache\ArrayStore;
use Illuminate\Cache\Repository;
use Illuminate\Contracts\Cache\Repository as CacheRepository;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Str;

uses(Tests\TestCase::class);

beforeEach(function () {
    config(['formy.sales.retry_enabled' => true]);
    $this->cache = new Repository(new ArrayStore());
    $this->guard = new SalesContactRetryGuard($this->cache);
    $this->request = SalesContactRequest::create('/sales/contact', 'POST', [
        'request_id' => (string) Str::uuid(),
        'name' => 'Synthetic Prospect',
        'email' => 'prospect@example.test',
        'phone' => '0501234567',
        'message' => 'Synthetic private inquiry',
    ]);
});

function expectSalesReplayRejection(Closure $operation, int $status, string $code): void
{
    try {
        $operation();
        test()->fail('Expected an explicit non-success replay response.');
    } catch (HttpResponseException $exception) {
        expect($exception->getResponse()->getStatusCode())->toBe($status);
        expect($exception->getResponse()->getData(true)['code'])->toBe($code);
    }
}

it('blocks concurrent work until the first claim has an accepted response', function () {
    $calls = 0;
    $response = $this->guard->run($this->request, function () use (&$calls) {
        $calls++;
        expectSalesReplayRejection(
            fn () => $this->guard->run($this->request, fn () => throw new RuntimeException('Duplicate work')),
            409,
            'sales_retry_pending',
        );
        return response()->json(['marketing_event' => ['id' => 'lead:synthetic']], 202);
    });

    $retry = $this->guard->run($this->request, fn () => throw new RuntimeException('Duplicate work'));
    expect($retry->getData(true))->toBe($response->getData(true));
    expect($calls)->toBe(1);
});

it('pins both claim and receipt expiry to the original 900-second window', function () {
    $this->freezeTime();
    $start = now();
    $first = $this->guard->run($this->request, function () {
        $this->travel(60)->seconds();
        return response()->json(['id' => 'first'], 202);
    });
    $this->travelTo($start->copy()->addSeconds(899));
    expect($this->guard->run($this->request, fn () => throw new RuntimeException('Duplicate work'))->getData(true))
        ->toBe($first->getData(true));
    $this->travelTo($start->copy()->addSeconds(900));

    // Expiry permits fresh work: this is deliberately not a durable guarantee.
    expect($this->guard->run($this->request, fn () => response()->json(['id' => 'after-expiry'], 202))->getData(true))
        ->toBe(['id' => 'after-expiry']);
});

it('stores no raw contact input or client request ID in the replay cache', function () {
    $this->request->merge(['acquisition' => ['utm_content' => 'private-campaign']]);
    $this->request->headers->set('referer', 'https://example.test/private?secret=synthetic');
    $this->request->files->set('attachments', [UploadedFile::fake()->createWithContent('private-brief.txt', 'Private attachment body')]);
    $this->guard->run($this->request, fn () => response()->json(['id' => 'opaque-event'], 202));
    $stored = json_encode($this->cache->getStore()->all(), JSON_THROW_ON_ERROR);
    expect($stored)->not->toContain('Synthetic Prospect', 'prospect@example.test', '0501234567', 'Synthetic private inquiry', $this->request->input('request_id'));
    expect($stored)->not->toContain('private-campaign', 'example.test/private', 'private-brief.txt', 'Private attachment body');
});

it('leaves a pending claim if the accepted receipt cannot be written', function () {
    $cache = Mockery::mock(CacheRepository::class);
    $entries = [];
    $cache->shouldReceive('add')->andReturnUsing(function ($key, $value) use (&$entries) {
        if (isset($entries[$key])) {
            return false;
        }
        $entries[$key] = $value;
        return true;
    });
    $cache->shouldReceive('get')->andReturnUsing(function ($key) use (&$entries) {
        return $entries[$key] ?? null;
    });
    $cache->shouldReceive('put')->once()->andReturn(false);
    $guard = new SalesContactRetryGuard($cache);
    $calls = 0;
    expectSalesReplayRejection(function () use ($guard, &$calls) {
        return $guard->run($this->request, function () use (&$calls) {
            $calls++;
            return response()->json(['id' => 'queued'], 202);
        });
    }, 503, 'sales_retry_uncertain');
    expectSalesReplayRejection(
        fn () => $guard->run($this->request, fn () => throw new RuntimeException('Duplicate work')),
        409,
        'sales_retry_pending',
    );
    expect($calls)->toBe(1);
});

it('propagates cache exceptions without unprotected work', function () {
    $cache = Mockery::mock(CacheRepository::class);
    $cache->shouldReceive('add')->once()->andThrow(new RuntimeException('Synthetic cache unavailable'));
    $calls = 0;
    expect(fn () => (new SalesContactRetryGuard($cache))->run($this->request, function () use (&$calls) {
        $calls++;
        return response()->json([], 202);
    }))->toThrow(RuntimeException::class, 'Synthetic cache unavailable');
    expect($calls)->toBe(0);
});

it('does not overwrite a new owner after cache eviction during old work', function () {
    expectSalesReplayRejection(fn () => $this->guard->run($this->request, function () {
        $this->cache->flush();
        $this->guard->run($this->request, fn () => response()->json(['id' => 'new-owner'], 202));
        return response()->json(['id' => 'old-owner'], 202);
    }), 503, 'sales_retry_uncertain');

    expect($this->guard->run($this->request, fn () => throw new RuntimeException('Duplicate work'))->getData(true))
        ->toBe(['id' => 'new-owner']);
});

it('does not persist an expired operation as accepted', function () {
    $this->freezeTime();
    expectSalesReplayRejection(fn () => $this->guard->run($this->request, function () {
        $this->travel(901)->seconds();
        return response()->json(['id' => 'late'], 202);
    }), 503, 'sales_retry_uncertain');
    expect($this->cache->getStore()->all())->toBeEmpty();
});

it('does not turn an invalid cached receipt into an accepted response', function () {
    $this->guard->run($this->request, fn () => response()->json(['id' => 'first'], 202));
    foreach ($this->cache->getStore()->all() as $key => $entry) {
        if (isset($entry['value']['state'])) {
            $this->cache->put($key, [], 900);
        }
    }
    expectSalesReplayRejection(
        fn () => $this->guard->run($this->request, fn () => throw new RuntimeException('Duplicate work')),
        503,
        'sales_retry_uncertain',
    );
});

it('propagates a cache write exception after handoff and leaves the original claim pending', function () {
    $realCache = $this->cache;
    $cache = Mockery::mock(CacheRepository::class);
    $cache->shouldReceive('add')->andReturnUsing(fn (...$args) => $realCache->add(...$args));
    $cache->shouldReceive('get')->andReturnUsing(fn (...$args) => $realCache->get(...$args));
    $cache->shouldReceive('put')->once()->andThrow(new RuntimeException('Synthetic receipt connection lost'));
    $guard = new SalesContactRetryGuard($cache);

    expect(fn () => $guard->run($this->request, fn () => response()->json(['id' => 'queued'], 202)))
        ->toThrow(RuntimeException::class, 'Synthetic receipt connection lost');
    expectSalesReplayRejection(
        fn () => $guard->run($this->request, fn () => throw new RuntimeException('Duplicate work')),
        409,
        'sales_retry_pending',
    );
});
