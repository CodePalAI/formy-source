<?php

use App\Models\UserFeatureFlag;
use Illuminate\Cache\Events\CacheHit;
use Illuminate\Database\QueryException;
use Illuminate\Cache\Events\CacheMissed;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use App\Service\FeatureFlags\FeatureFlags;
use App\Service\FeatureFlags\UnknownFeatureFlagException;
use App\Service\Plans\PlanPolicy;

/*
|--------------------------------------------------------------------------
| Account feature flags
|--------------------------------------------------------------------------
|
| Per-account overrides that grant one person a capability their plan — or
| the deployment — does not otherwise sell. Every test here pins one of the
| two directions this can go wrong: a grant that fails to reach the feature
| it was supposed to unlock, or a grant that reaches further than the
| account it was written for.
|
*/

beforeEach(function () {
    config(['feature-flags.enabled' => true]);
});

it('only recognises flags declared in the registry', function () {
    expect(FeatureFlags::isKnown('morning_integration'))->toBeTrue()
        ->and(FeatureFlags::isKnown('not_a_real_flag'))->toBeFalse()
        ->and(FeatureFlags::knownKeys())->toContain('morning_integration');
});

it('refuses to write a flag that is not in the registry', function () {
    $user = $this->createUser();

    expect(fn () => FeatureFlags::set($user, 'not_a_real_flag', true))
        ->toThrow(UnknownFeatureFlagException::class);

    expect(UserFeatureFlag::count())->toBe(0);
});

it('grants and withdraws a flag on a user', function () {
    $user = $this->createUser();

    expect(FeatureFlags::userHas($user, 'morning_integration'))->toBeFalse();

    FeatureFlags::set($user, 'morning_integration', true);
    expect(FeatureFlags::userHas($user->fresh(), 'morning_integration'))->toBeTrue();

    FeatureFlags::set($user, 'morning_integration', false);
    expect(FeatureFlags::userHas($user->fresh(), 'morning_integration'))->toBeFalse();
});

it('keeps a withdrawn grant as history rather than deleting the row', function () {
    // Support needs to answer "who turned this on, and when did it come back
    // off" months later. Deleting the row loses the only record of that.
    $actor = $this->createUser();
    $user = $this->createUser();

    FeatureFlags::set($user, 'morning_integration', true, $actor, 'pilot customer');
    FeatureFlags::set($user, 'morning_integration', false, $actor, 'pilot ended');

    $row = UserFeatureFlag::where('user_id', $user->id)->sole();

    expect($row->enabled)->toBeFalse()
        ->and($row->note)->toBe('pilot ended')
        ->and($row->granted_by)->toBe($actor->id)
        ->and(UserFeatureFlag::where('user_id', $user->id)->count())->toBe(1);
});

it('stops honouring every grant when the master switch is off', function () {
    // The single lever ops can pull if an override turns out to be the thing
    // breaking production. It must beat the stored rows, not merely hide the
    // admin UI.
    $user = $this->createUser();
    FeatureFlags::set($user, 'morning_integration', true);

    expect(FeatureFlags::userHas($user->fresh(), 'morning_integration'))->toBeTrue();

    config(['feature-flags.enabled' => false]);

    expect(FeatureFlags::systemEnabled())->toBeFalse()
        ->and(FeatureFlags::userHas($user->fresh(), 'morning_integration'))->toBeFalse()
        ->and(FeatureFlags::forUser($user->fresh()))->toBe([])
        ->and(FeatureFlags::activeKeys())->toBe([]);
});

it('ignores a stored flag that has since been dropped from the registry', function () {
    // Retiring a flag means deleting its config entry. The rows outlive that,
    // and they must not keep granting something the code no longer gates.
    $user = $this->createUser();
    FeatureFlags::set($user, 'morning_integration', true);

    config(['feature-flags.flags' => []]);
    FeatureFlags::invalidate($user);

    expect(FeatureFlags::forUser($user->fresh()))->toBe([])
        ->and(FeatureFlags::userHas($user->fresh(), 'morning_integration'))->toBeFalse();
});

it('spreads a flag to workspaces the user administers', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);

    FeatureFlags::set($user, 'morning_integration', true);

    expect(FeatureFlags::workspaceHas($workspace->fresh(), 'morning_integration'))->toBeTrue();
});

it('does not spread a flag through a non-admin membership', function () {
    // A flag is a grant to an account, and it travels to the workspaces that
    // account controls. Following a plain membership would let one flagged
    // user unlock a capability for every team they were ever invited to.
    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner);

    $member = $this->createUser();
    $member->workspaces()->sync([$workspace->id => ['role' => 'user']], false);

    FeatureFlags::set($member, 'morning_integration', true);

    expect(FeatureFlags::userHas($member->fresh(), 'morning_integration'))->toBeTrue()
        ->and(FeatureFlags::workspaceHas($workspace->fresh(), 'morning_integration'))->toBeFalse();
});

it('does not leak a flag to the other workspaces of an unflagged co-owner', function () {
    $flagged = $this->createUser();
    $shared = $this->createUserWorkspace($flagged);

    $coOwner = $this->createUser();
    $coOwner->workspaces()->sync([$shared->id => ['role' => 'admin']], false);
    $private = $this->createUserWorkspace($coOwner);

    FeatureFlags::set($flagged, 'morning_integration', true);

    expect(FeatureFlags::workspaceHas($shared->fresh(), 'morning_integration'))->toBeTrue()
        ->and(FeatureFlags::workspaceHas($private->fresh(), 'morning_integration'))->toBeFalse();
});

it('reports a flag as active for the deployment only while someone holds it', function () {
    // `activeKeys` is what lets a deployment-level switch stay off for
    // everyone but the accounts that were granted an exception. If it ever
    // reported a key nobody holds, the switch would be off in name only.
    expect(FeatureFlags::activeKeys())->toBe([])
        ->and(FeatureFlags::deploymentFlagOverridden('morning.enabled'))->toBeFalse();

    $user = $this->createUser();
    FeatureFlags::set($user, 'morning_integration', true);

    expect(FeatureFlags::activeKeys())->toBe(['morning_integration'])
        ->and(FeatureFlags::deploymentFlagOverridden('morning.enabled'))->toBeTrue();

    FeatureFlags::set($user, 'morning_integration', false);

    expect(FeatureFlags::activeKeys())->toBe([])
        ->and(FeatureFlags::deploymentFlagOverridden('morning.enabled'))->toBeFalse();
});

it('grants the mapped plan feature to a flagged workspace on a plan that does not include it', function () {
    // The single hook that makes every downstream gate override-aware. If
    // PlanPolicy did not answer true here, each gate would need its own
    // flag check and one of them would eventually be missed.
    config(['formy.pricing_enabled' => true]);

    $user = $this->actingAsTierUser('lite');
    $workspace = $this->createUserWorkspace($user);

    expect(PlanPolicy::workspaceHasFeature($workspace, 'morning_integration'))->toBeFalse();

    FeatureFlags::set($user, 'morning_integration', true);
    $workspace = $workspace->fresh();

    expect(PlanPolicy::workspaceHasFeature($workspace, 'morning_integration'))->toBeTrue()
        ->and(PlanPolicy::workspaceFeatures($workspace)['morning_integration'])->toBeTrue();
});

it('cannot invent a feature the plan matrix does not declare', function () {
    // A typo in the registry's `plan_feature` must not add an unknown key to
    // the map the client reads, or the client starts branching on a feature
    // no plan can ever grant back.
    config([
        'formy.pricing_enabled' => true,
        'feature-flags.flags.morning_integration.plan_feature' => 'not_a_plan_feature',
    ]);

    $user = $this->actingAsTierUser('lite');
    $workspace = $this->createUserWorkspace($user);
    FeatureFlags::set($user, 'morning_integration', true);

    expect(PlanPolicy::workspaceFeatures($workspace->fresh()))
        ->not->toHaveKey('not_a_plan_feature');
});

it('drops a users cached flags as soon as they change', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);

    // Warm both caches, then flip the flag and read again.
    expect(FeatureFlags::forUser($user))->toBe([])
        ->and(FeatureFlags::forWorkspace($workspace))->toBe([]);

    FeatureFlags::set($user, 'morning_integration', true);

    expect(FeatureFlags::forUser($user))->toBe(['morning_integration'])
        ->and(FeatureFlags::forWorkspace($workspace))->toBe(['morning_integration']);
});

it('describes every registry flag for the admin panel, granted or not', function () {
    $actor = $this->createUser();
    $user = $this->createUser();
    FeatureFlags::set($user, 'morning_integration', true, $actor, 'pilot customer');

    $state = collect(FeatureFlags::stateForUser($user->fresh()))->keyBy('key');

    expect($state)->toHaveKey('morning_integration');

    $morning = $state['morning_integration'];

    expect($morning['enabled'])->toBeTrue()
        ->and($morning['effective'])->toBeTrue()
        ->and($morning['dangerous'])->toBeTrue()
        ->and($morning['note'])->toBe('pilot customer')
        ->and($morning['granted_by']['id'])->toBe($actor->id)
        ->and($morning['label'])->not->toBeEmpty();
});

it('separates a stored grant from its effect while the master switch is off', function () {
    // The admin panel has to show that the row is still on but doing nothing,
    // otherwise support re-toggles it trying to fix an unrelated problem.
    $user = $this->createUser();
    FeatureFlags::set($user, 'morning_integration', true);

    config(['feature-flags.enabled' => false]);

    $morning = collect(FeatureFlags::stateForUser($user->fresh()))
        ->keyBy('key')['morning_integration'];

    expect($morning['enabled'])->toBeTrue()
        ->and($morning['effective'])->toBeFalse();
});

it('never lets an account grant change the public deployment flag payload', function () {
    // Two different things are called "feature flags" in this codebase. The
    // other one is served unauthenticated, to every visitor, from one global
    // cache. If a grant could move it, one customer's exception would be
    // announced to the world and — worse — served to everyone as if it were
    // theirs. Compared byte for byte, with the cache cleared in between so
    // the caching is not what makes them match.
    config(['morning.enabled' => false]);

    Cache::flush();
    $before = $this->getJson(route('content.feature-flags'))->assertSuccessful()->json();

    $user = $this->createUser();
    FeatureFlags::set($user, 'morning_integration', true);

    Cache::flush();
    $after = $this->getJson(route('content.feature-flags'))->assertSuccessful()->json();

    expect($after)->toEqual($before)
        ->and(data_get($after, 'integrations.morning'))->toBeFalse();
});

it('survives being deployed before its migration has run', function () {
    // The integration registry reaches this class on the form submission path
    // and the integration configuration API, and new code serves traffic
    // before migrations finish. Without a table check that window is a 500 on
    // every submission — and because Cache::remember stores nothing when its
    // callback throws, it would keep throwing rather than settling.
    Cache::flush();
    Schema::drop('user_feature_flags');
    app()->forgetScopedInstances();

    expect(FeatureFlags::activeKeys())->toBe([])
        ->and(FeatureFlags::flaggedUserIds())->toBe([])
        ->and(FeatureFlags::deploymentFlagOverridden('morning.enabled'))->toBeFalse();

    // The registry read that would otherwise have thrown.
    expect(fn () => \App\Models\Integration\FormIntegration::getAllIntegrations())
        ->not->toThrow(Exception::class);
});

it('lets a real database fault surface instead of reporting nobody holds a flag', function () {
    // The other half of the deploy-window guard, and the half whose failure is
    // invisible: swallowing a genuine fault would quietly close every granted
    // capability while looking healthy.
    //
    // A *different* missing table is the sharp case, because the guard also
    // wraps the cache read. On a database cache store whose table is missing
    // the failure is the same driver code and the same "no such table"
    // wording as the tolerated one, and is distinguished only by the table
    // name. Matching on the wording alone would report "nobody holds a flag"
    // every time the cache backend broke. (The store's own `cache` table
    // exists now, for the durable throttles, so the store is pointed at one
    // that does not.)
    config(['cache.default' => 'database', 'cache.stores.database.table' => 'cache_table_that_is_missing']);
    Cache::purge('database');
    app()->forgetScopedInstances();

    expect(fn () => FeatureFlags::activeKeys())->toThrow(QueryException::class);
});

it('classifies the missing table without a second query', function () {
    // Pins the mechanism, not just the outcome. Re-probing the schema here
    // would work on SQLite and MySQL and silently defeat the guard on
    // PostgreSQL, where a failed statement aborts the surrounding transaction
    // and the probe itself throws.
    Cache::flush();
    app()->forgetScopedInstances();
    Schema::drop('user_feature_flags');

    $queries = 0;
    DB::listen(function () use (&$queries) {
        $queries++;
    });

    expect(FeatureFlags::activeKeys())->toBe([]);

    // `DB::listen` only fires for queries that succeed, so the failed attempt
    // is invisible here and zero means "nothing ran after it". Restoring the
    // schema probe would make this 1, because that probe succeeds.
    expect($queries)->toBe(0);
});

it('answers a feature no live flag grants without querying the database', function () {
    // `workspaceFeatures()` is rendered for guests on every public form, and
    // asks about every key in the plan matrix. Only one of them can be granted
    // by the one live flag; the rest must not each cost a lookup.
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    FeatureFlags::set($user, 'morning_integration', true);

    // Warm the install-wide grant set and the workspace's plan tier, so what
    // is measured is the flag layer's own cost and not entitlement resolution
    // that happened with or without this feature.
    FeatureFlags::activeKeys();
    PlanPolicy::tierForWorkspace($workspace);

    $workspace = $workspace->fresh();
    PlanPolicy::tierForWorkspace($workspace);

    $queries = [];
    DB::listen(function ($query) use (&$queries) {
        $queries[] = $query->sql;
    });

    expect(PlanPolicy::workspaceHasFeature($workspace, 'custom_code'))->toBeFalse();

    expect($queries)->toBe([]);
});

it('reads the install-wide grant map once per request, not once per question', function () {
    // `Cache::remember` hits the store on every call, and this map is consulted
    // several times per entitlement question — which `FormResource` then asks
    // once per form. Unmemoised, a 100-form list multiplies store round trips
    // (and Sentry cache spans) by 300, which is the regression `CachesAttributes`
    // exists to prevent.
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    FeatureFlags::set($user, 'morning_integration', true);

    app()->forgetScopedInstances();
    Cache::forget('feature_flags:active_holders');

    $reads = 0;
    Event::listen(function (CacheHit|CacheMissed $event) use (&$reads) {
        if ($event->key === 'feature_flags:active_holders') {
            $reads++;
        }
    });

    PlanPolicy::workspaceFeatures($workspace);
    PlanPolicy::workspaceFeatures($workspace);
    PlanPolicy::workspaceHasFeature($workspace, 'morning_integration');

    expect($reads)->toBe(1);
});

it('lets a write through its own memo so the operator sees what they just did', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);

    // Warm the memo with "nobody holds anything".
    expect(FeatureFlags::activeKeys())->toBe([]);

    FeatureFlags::set($user, 'morning_integration', true);

    expect(FeatureFlags::activeKeys())->toBe(['morning_integration'])
        ->and(FeatureFlags::workspaceHas($workspace->fresh(), 'morning_integration'))->toBeTrue();
});

it('does not grant a flag whose plan feature no tier declares', function () {
    // The other direction of the agreement between the two gates: a flag
    // pointing at a feature the matrix never declares must grant nothing, or
    // the server would allow something no client gate can even see.
    config(['feature-flags.flags.ghost_feature' => [
        'label' => 'Ghost',
        'plan_feature' => 'not_a_declared_feature',
    ]]);

    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    FeatureFlags::set($user, 'ghost_feature', true);

    $workspace = $workspace->fresh();

    expect(PlanPolicy::workspaceHasFeature($workspace, 'not_a_declared_feature'))->toBeFalse()
        ->and(PlanPolicy::workspaceFeatures($workspace))->not->toHaveKey('not_a_declared_feature');
});

it('resolves a granted feature with a single narrow lookup, then memoises it', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    FeatureFlags::set($user, 'morning_integration', true);

    FeatureFlags::activeKeys();
    PlanPolicy::tierForWorkspace($workspace);

    $workspace = $workspace->fresh();
    PlanPolicy::tierForWorkspace($workspace);

    $queries = 0;
    DB::listen(function ($query) use (&$queries) {
        $queries++;
    });

    expect(PlanPolicy::workspaceHasFeature($workspace, 'morning_integration'))->toBeTrue();

    // One read: "is any flagged account an admin of this workspace". Which
    // flags those accounts hold is already known from the cached grant set,
    // so there is no second lookup.
    expect($queries)->toBe(1);

    // Several gates ask during one render; they must share one answer.
    PlanPolicy::workspaceHasFeature($workspace, 'morning_integration');
    PlanPolicy::workspaceFeatures($workspace);

    expect($queries)->toBe(1);
});

it('grants a flagged feature even on a tier whose matrix omits the key', function () {
    // `workspaceHasFeature` and `workspaceFeatures` have to agree. If the map
    // the client gates its UI on said false while the server gate said true,
    // the capability would be reachable by API and invisible in the product.
    config(['formy.pricing_enabled' => true]);
    config(['plans.tiers.free.features' => array_diff_key(
        (array) config('plans.tiers.free.features', []),
        ['morning_integration' => true],
    )]);

    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    FeatureFlags::set($user, 'morning_integration', true);

    $workspace = $workspace->fresh();

    expect(PlanPolicy::workspaceHasFeature($workspace, 'morning_integration'))->toBeTrue()
        ->and(PlanPolicy::workspaceFeatures($workspace)['morning_integration'] ?? null)->toBeTrue();
});
