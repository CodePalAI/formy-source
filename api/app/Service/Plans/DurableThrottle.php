<?php

namespace App\Service\Plans;

use Illuminate\Support\Facades\Cache;

/**
 * "At most once a day" that survives a deploy.
 *
 * The default cache store is Redis, and every API boot runs
 * `optimize:clear`, which empties it. The owner alerts promise a message at
 * most once a day or once a week; kept there, each deploy, scale-out or
 * php-fpm restart reset that promise and the owner heard it again. The
 * database store is left alone by those clears, and `add` there is a single
 * insert on a unique key, so exactly one caller wins the window.
 */
final class DurableThrottle
{
    public const STORE = 'database';

    /** True for the first caller in the window, false for every other. */
    public static function claim(string $key, \DateTimeInterface|\DateInterval|int $ttl): bool
    {
        return Cache::store(self::STORE)->add('durable-throttle:'.$key, true, $ttl);
    }
}
