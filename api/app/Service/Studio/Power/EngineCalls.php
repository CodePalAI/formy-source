<?php

namespace App\Service\Studio\Power;

use Illuminate\Cache\RedisStore;
use Illuminate\Support\Str;
use Throwable;

/**
 * Calls to a docs engine that have not answered yet, from every task.
 *
 * Kept as a Redis sorted set of call ids scored by their start, rather than a
 * counter: an id is removed when its call ends, and one whose call never
 * ended (its process died) stops counting once it is older than the longest
 * engine timeout plus a margin. Nothing can go negative and hide the next
 * call, and nothing leaked can hold Studio up for more than that window.
 *
 * Never throws: a call to the engine must not fail because this bookkeeping
 * did.
 */
class EngineCalls
{
    public const KEY = 'studio:power:inflight';

    /** Seconds past the longest engine timeout a call still counts. */
    private const MARGIN_SECONDS = 60;

    public function start(): ?string
    {
        $id = Str::random(16);

        try {
            $redis = $this->redis();
            if ($redis !== null) {
                [$connection, $key] = $redis;
                $connection->zadd($key, [$id => now()->getTimestamp()]);
                $connection->expire($key, $this->window() * 2);
            } else {
                $calls = $this->fallback();
                $calls[$id] = now()->getTimestamp();
                StudioPower::cache()->put(self::KEY, $calls, $this->window() * 2);
            }
        } catch (Throwable) {
            return null;
        }

        return $id;
    }

    public function finish(?string $id): void
    {
        if ($id === null) {
            return;
        }

        try {
            $redis = $this->redis();
            if ($redis !== null) {
                [$connection, $key] = $redis;
                $connection->zrem($key, $id);
            } else {
                $calls = $this->fallback();
                unset($calls[$id]);
                StudioPower::cache()->put(self::KEY, $calls, $this->window() * 2);
            }
        } catch (Throwable) {
            // Counted until the window passes.
        }
    }

    /** Calls started within the window and not finished. May throw: the controller then makes no change. */
    public function count(): int
    {
        $since = now()->getTimestamp() - $this->window();
        $redis = $this->redis();
        if ($redis !== null) {
            [$connection, $key] = $redis;
            $connection->zremrangebyscore($key, '-inf', '(' . $since);

            return (int) $connection->zcount($key, $since, '+inf');
        }

        return count(array_filter($this->fallback(), static fn ($started) => (int) $started >= $since));
    }

    /** The longest engine timeout (convert, apply, match: 270 s today) plus a margin. */
    public function window(): int
    {
        $timeouts = array_map('intval', (array) config('services.docs_engine.timeouts', []));

        return max(60, $timeouts === [] ? 300 : max($timeouts)) + self::MARGIN_SECONDS;
    }

    /** @return array{0: \Illuminate\Redis\Connections\Connection, 1: string}|null */
    private function redis(): ?array
    {
        $store = StudioPower::cache()->getStore();
        if (! $store instanceof RedisStore) {
            return null;
        }

        return [$store->connection(), $store->getPrefix() . self::KEY];
    }

    /** @return array<string, int> */
    private function fallback(): array
    {
        $calls = StudioPower::cache()->get(self::KEY);

        return is_array($calls) ? $calls : [];
    }
}
