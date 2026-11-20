<?php

namespace App\Service\Morning\Partner;

use Illuminate\Cache\RateLimiter;
use Illuminate\Contracts\Cache\Repository;
use Illuminate\Support\Facades\Cache;

/**
 * Durable Morning partner state that must survive API boots.
 *
 * The default cache store is flushed by `artisan optimize:clear` on every API
 * container boot. Approval state, operational dedupe and provider quota flags
 * live in Laravel's database cache store instead.
 */
final class MorningDurableCache
{
    public const STORE = 'database';

    public static function store(): Repository
    {
        return Cache::store(self::STORE);
    }

    public static function rateLimiter(): RateLimiter
    {
        return new RateLimiter(self::store());
    }
}
