<?php

use App\Models\Traits\CachesAttributes;
use Illuminate\Contracts\Cache\Factory as CacheFactoryContract;
use Illuminate\Database\Eloquent\Model;

/**
 * `remember()` consulted the cache store on every single call, so reading one
 * attribute N times in a request cost N round-trips to Redis for a value that
 * cannot change mid-request. With `sentry.tracing.cache` enabled each of those
 * also produced a `cache.get` span: a measured
 * `/open/workspaces/{workspace}/forms` transaction carried 20 spans for
 * `workspaces.8.is_pro` and 10 for `plan_tier`. Sentry rejects a transaction
 * outright past ~1000 spans, which was silently discarding ~210 transactions
 * (210k spans) a week.
 *
 * These tests pin the memo *and* the two ways it must give way — an explicit
 * forget, and a save that moves `updated_at` — because a memo that outlives its
 * invalidation is worse than no memo at all.
 */
class CountingCacheRepository
{
    public int $calls = 0;

    /** @var array<string, mixed> */
    public array $store = [];

    public function remember(string $key, $ttl, Closure $callback)
    {
        return $this->resolve($key, $callback);
    }

    public function rememberForever(string $key, Closure $callback)
    {
        return $this->resolve($key, $callback);
    }

    public function forget(string $key): bool
    {
        unset($this->store[$key]);

        return true;
    }

    private function resolve(string $key, Closure $callback)
    {
        $this->calls++;

        if (! array_key_exists($key, $this->store)) {
            $this->store[$key] = $callback();
        }

        return $this->store[$key];
    }
}

class CachesAttributesStub extends Model
{
    use CachesAttributes;

    protected $table = 'stub_models';

    public $timestamps = false;

    /** @var string[] */
    public $cachableAttributes = ['tier'];

    public int $computed = 0;

    public CountingCacheRepository $repository;

    /** Stand in for a persisted row without touching the database. */
    public function __construct(array $attributes = [])
    {
        parent::__construct($attributes);

        $this->repository = new CountingCacheRepository();
        $this->exists = true;
        $this->setAttribute('id', 8);
    }

    public function tier(): string
    {
        return $this->remember('tier', 15 * 60, function (): string {
            $this->computed++;

            return 'pro';
        });
    }

    /** Exposes the protected key builder so a test can seed the fake store. */
    public function tierCacheKey(): string
    {
        return $this->getCacheKey('tier');
    }

    protected function getCacheRepository(): mixed
    {
        return $this->repository;
    }

    protected function getCacheFactory(): CacheFactoryContract
    {
        throw new RuntimeException('The factory must not be needed once a repository is injected.');
    }
}

describe('CachesAttributes in-request memo', function () {
    it('hits the cache store only once no matter how often the attribute is read', function () {
        $model = new CachesAttributesStub();

        $values = collect(range(1, 20))->map(fn () => $model->tier())->unique();

        expect($values->all())->toBe(['pro'])
            ->and($model->repository->calls)->toBe(1)
            ->and($model->computed)->toBe(1);
    });

    it('still returns the value the store holds rather than a locally computed one', function () {
        $model = new CachesAttributesStub();
        $model->repository->store[$model->tierCacheKey()] = 'enterprise';

        expect($model->tier())->toBe('enterprise')
            ->and($model->computed)->toBe(0);
    });

    it('consults the store again after the attribute is forgotten', function () {
        $model = new CachesAttributesStub();

        $model->tier();
        $model->forget('tier');
        $model->tier();

        expect($model->repository->calls)->toBe(2);
    });

    it('consults the store again after flush clears the cachable attributes', function () {
        $model = new CachesAttributesStub();

        $model->tier();
        $model->flush();
        $model->tier();

        expect($model->repository->calls)->toBe(2);
    });

    it('does not serve a memo whose cache key has moved on', function () {
        // getCacheKey() embeds updated_at, so a save that touches the timestamp
        // changes the key. The memo has to notice, or the model would keep
        // reporting a value the store itself would already have missed on.
        $model = new CachesAttributesStub();
        $model->tier();

        $model->setAttribute('updated_at', now()->addMinute());

        $model->tier();

        expect($model->repository->calls)->toBe(2);
    });

    it('keeps memoizing per instance rather than leaking across models', function () {
        $first = new CachesAttributesStub();
        $second = new CachesAttributesStub();

        $first->tier();
        $second->tier();

        expect($first->repository->calls)->toBe(1)
            ->and($second->repository->calls)->toBe(1);
    });

    it('rejects a negative ttl exactly as before', function () {
        $model = new CachesAttributesStub();

        expect(fn () => $model->remember('tier', -1, fn () => 'x'))
            ->toThrow(InvalidArgumentException::class);
    });

    it('leaves the unsaved/zero-ttl path resolving without the store', function () {
        $model = new CachesAttributesStub();

        $first = $model->remember('volatile', 0, fn () => 'a');
        $second = $model->remember('volatile', 0, fn () => 'b');

        expect([$first, $second])->toBe(['a', 'a'])
            ->and($model->repository->calls)->toBe(0);
    });
});
