<?php

namespace App\Models\Traits;

use App\Models\User;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\NativeEntitlementScope;
use Closure;
use Illuminate\Contracts\Cache\Factory as CacheFactoryContract;
use Illuminate\Contracts\Cache\Repository as CacheRepository;
use Illuminate\Database\Eloquent\Model;
use InvalidArgumentException;

/**
 * @property string|null $attributeCachePrefix
 * @property string|null $attributeCacheStore
 * @property string[]|null $cachableAttributes
 *
 * @mixin Model
 */
trait CachesAttributes
{
    /** @var array<string, mixed> */
    protected $attributeCache = [];

    /**
     * In-request memo for attributes that are backed by the cache store.
     *
     * `remember()` used to call the store on *every* access, so reading
     * `$workspace->is_pro` twenty times in one request meant twenty Redis
     * round-trips for a value that cannot change mid-request. On a list
     * endpoint that is O(forms) round-trips, and with `sentry.tracing.cache`
     * on it also emitted one `cache.get` span each: a single
     * `/open/workspaces/{workspace}/forms` call was measured at 20 spans for
     * `workspaces.8.is_pro` plus 10 for `plan_tier`. Past ~1000 spans Sentry
     * rejects the whole transaction as `too_large`, which was discarding
     * ~210 transactions (210k spans) a week — the endpoints most worth
     * watching were the ones going unwatched.
     *
     * Entries are `[key => <cache key>, value => <resolved value>]`. Storing
     * the key lets a read verify the memo still matches `getCacheKey()`,
     * which embeds `updated_at` — so saving the model invalidates the memo
     * exactly when it invalidates the underlying cache entry, rather than
     * serving a value the store would already have missed on.
     *
     * @var array<string, array{key: string, value: mixed}>
     */
    protected $resolvedAttributeCache = [];

    protected static int $withoutPersistentAttributeCacheDepth = 0;

    public static function withoutPersistentAttributeCache(Closure $callback): mixed
    {
        static::$withoutPersistentAttributeCacheDepth++;
        try {
            return $callback();
        } finally {
            static::$withoutPersistentAttributeCacheDepth--;
        }
    }

    /** Whether a caller in this request asked for nothing to reach the cache store. */
    public static function persistentAttributeCacheSuspended(): bool
    {
        return static::$withoutPersistentAttributeCacheDepth > 0;
    }

    public static function bootCachesAttributes(): void
    {
        static::deleting(function (Model $model): void {
            /** @var Model|CachableAttributes $model */
            $snapshot = clone $model;
            $snapshot->unsetRelations();
            $model->getConnection()->afterCommit(static fn () => $snapshot->flush());
        });
    }

    public function getAttribute($key)
    {
        if (is_string($key) && NativeEntitlementScope::tracksAttribute($this, $key)
            && ($scope = app(NativeEntitlementRoots::class)->current()) !== null) {
            return $scope->attribute($this, $key, fn () => parent::getAttribute($key));
        }

        return parent::getAttribute($key);
    }

    public function remember(string $attribute, ?int $ttl, Closure $callback)
    {
        if (($this instanceof User && $attribute === 'active_license')
            || NativeEntitlementScope::tracksAttribute($this, $attribute)) {
            $scope = app(NativeEntitlementRoots::class)->current();
            if ($scope !== null) {
                return $attribute === 'active_license'
                    ? $scope->activeLicense($this, $callback)
                    : $callback();
            }
        }
        if ($ttl === 0 || ! $this->exists || (static::$withoutPersistentAttributeCacheDepth > 0 && ($ttl === null || $ttl > 0))) {
            if (! isset($this->attributeCache[$attribute])) {
                $this->attributeCache[$attribute] = value($callback);
            }

            return $this->attributeCache[$attribute];
        }

        if ($ttl === null) {
            return $this->rememberResolved($attribute, fn (string $key) => $this->getCacheRepository()->rememberForever($key, $callback));
        }

        if ($ttl < 0) {
            throw new InvalidArgumentException("The TTL has to be null, 0 or any positive number - you provided `{$ttl}`.");
        }

        return $this->rememberResolved($attribute, fn (string $key) => $this->getCacheRepository()->remember($key, $ttl, $callback));
    }

    /**
     * Resolve a cache-backed attribute at most once per request.
     *
     * The store is only consulted when there is no memo for this attribute or
     * the model has been saved since (see `$resolvedAttributeCache`). `$resolve`
     * receives the cache key so both TTL variants share this path.
     */
    protected function rememberResolved(string $attribute, Closure $resolve)
    {
        $key = $this->getCacheKey($attribute);
        $memo = $this->resolvedAttributeCache[$attribute] ?? null;

        if (is_array($memo) && $memo['key'] === $key) {
            return $memo['value'];
        }

        $value = $resolve($key);

        $this->resolvedAttributeCache[$attribute] = ['key' => $key, 'value' => $value];

        return $value;
    }

    public function rememberForever(string $attribute, Closure $callback)
    {
        return $this->remember($attribute, null, $callback);
    }

    public function forget(string $attribute): bool
    {
        unset($this->attributeCache[$attribute], $this->resolvedAttributeCache[$attribute]);

        if (! $this->exists) {
            return true;
        }

        return $this->getCacheRepository()->forget($this->getCacheKey($attribute));
    }

    public function flush(): bool
    {
        $result = true;

        foreach ($this->cachableAttributes ?? [] as $attribute) {
            $result = $this->forget($attribute) ? $result : false;
        }

        return $result;
    }

    protected function getCacheKey(string $attribute): string
    {
        return implode('.', [
            $this->attributeCachePrefix ?? 'model_attribute_cache',
            $this->getConnectionName() ?? 'connection',
            $this->getTable(),
            $this->getKey(),
            $attribute,
            $this->updated_at?->timestamp ?? '0',
        ]);
    }

    protected function getCacheRepository(): CacheRepository
    {
        return $this->getCacheFactory()->store($this->attributeCacheStore);
    }

    protected function getCacheFactory(): CacheFactoryContract
    {
        return app('cache');
    }
}
