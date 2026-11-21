<?php

namespace Tests\Feature\Console;

use Illuminate\Contracts\Cache\Store;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Config;

/**
 * A cache store whose every operation fails the way a networked cache does when
 * it can't be reached — which is what ElastiCache DNS blips look like in
 * production (`RedisException: getaddrinfo ... failed: Try again`).
 */
class UnreachableStore implements Store
{
    private function boom(): never
    {
        throw new \RuntimeException('php_network_getaddresses: getaddrinfo failed: Try again');
    }

    public function get($key)
    {
        $this->boom();
    }

    public function many(array $keys)
    {
        $this->boom();
    }

    public function put($key, $value, $seconds)
    {
        $this->boom();
    }

    public function putMany(array $values, $seconds)
    {
        $this->boom();
    }

    public function increment($key, $value = 1)
    {
        $this->boom();
    }

    public function decrement($key, $value = 1)
    {
        $this->boom();
    }

    public function forever($key, $value)
    {
        $this->boom();
    }

    public function forget($key)
    {
        $this->boom();
    }

    public function flush()
    {
        $this->boom();
    }

    public function getPrefix()
    {
        return '';
    }
}

beforeEach(function () {
    Config::set('app.self_hosted', true);
});

function makeCacheUnreachable(): void
{
    Cache::extend('unreachable', fn ($app) => Cache::repository(new UnreachableStore()));
    Config::set('cache.stores.unreachable', ['driver' => 'unreachable']);
    Config::set('cache.default', 'unreachable');
    Cache::forgetDriver('unreachable');
}

it('records the heartbeat when the cache is reachable', function () {
    $this->artisan('app:scheduler-status', ['--mode' => 'record'])
        ->assertExitCode(0);

    expect(Cache::get('scheduler_last_run_timestamp'))->not->toBeNull();
});

it('fails cleanly instead of throwing when the cache write blows up', function () {
    // The heartbeat runs every minute, so a transient cache outage must degrade
    // to an unhealthy exit code rather than an unhandled exception per tick.
    makeCacheUnreachable();

    $this->artisan('app:scheduler-status', ['--mode' => 'record'])
        ->assertExitCode(1);
});

it('fails cleanly instead of throwing when the cache read blows up', function () {
    makeCacheUnreachable();

    $this->artisan('app:scheduler-status')
        ->assertExitCode(1);
});

it('reports healthy when the recorded heartbeat is recent', function () {
    Cache::put('scheduler_last_run_timestamp', Carbon::now()->getTimestamp(), Carbon::now()->addHours(2));

    $this->artisan('app:scheduler-status', ['--max-minutes' => 3])
        ->assertExitCode(0);
});

it('reports unhealthy when the recorded heartbeat is stale', function () {
    Cache::put(
        'scheduler_last_run_timestamp',
        Carbon::now()->subMinutes(30)->getTimestamp(),
        Carbon::now()->addHours(2)
    );

    $this->artisan('app:scheduler-status', ['--max-minutes' => 3])
        ->assertExitCode(1);
});
