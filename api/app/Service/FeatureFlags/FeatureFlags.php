<?php

namespace App\Service\FeatureFlags;

use App\Models\User;
use App\Models\UserFeatureFlag;
use App\Models\Workspace;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementFailure;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\NativeEntitlementChanges;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Cache;

/**
 * Read/write API for per-account feature flags.
 *
 * Three things this class is responsible for keeping true:
 *
 *  1. **Unknown flags never grant.** Only keys declared in
 *     `config/feature-flags.php` are honoured, on read as well as on write.
 *     Deleting a registry entry therefore neutralises its rows immediately,
 *     which is what makes retiring a flag safe without a data migration.
 *
 *  2. **The master switch is absolute.** `feature-flags.enabled` short-circuits
 *     every read, so one env flip returns the whole install to plan+config
 *     entitlement. The first flag hands out an irreversible fiscal-document
 *     writer; the ability to withdraw every grant in one action is the reason
 *     that flag was allowed to override a deployment kill switch at all.
 *
 *  3. **Hot paths do not query.** `deploymentFlagOverridden()` runs inside the
 *     integration registry, which is read on every integration operation, so
 *     the "is this flag live for anyone" answer is cached and invalidated on
 *     write rather than recomputed per call.
 */
class FeatureFlags
{
    /**
     * Cache key for who holds which flag on this install. Deliberately
     * install-wide rather than per-user: the registry question is "does this
     * install grant this to anybody", and the per-workspace gates downstream
     * still decide who.
     *
     * The name carries the shape. An earlier revision cached a bare list of
     * flag names under `feature_flags:active_keys`; reading one of those as a
     * holder map would quietly yield "nobody holds anything" for a whole TTL,
     * so the new shape gets a new key and the old entry is simply never read.
     */
    private const ACTIVE_HOLDERS_CACHE = 'feature_flags:active_holders';

    /**
     * Container key for this request's memo. Holds the install-wide grant set
     * and, during a deploy window, the fact that the table is not there yet.
     */
    private const REQUEST_MEMO = 'feature_flags.request_memo';

    /**
     * How long a resolved per-model flag list is cached. Matches the TTL the
     * plan tier already uses, so entitlement answers on one model expire
     * together instead of disagreeing for a few minutes.
     */
    private const MODEL_CACHE_TTL = 5 * 60;

    /**
     * Is the override layer switched on at all?
     */
    public static function systemEnabled(): bool
    {
        return (bool) config('feature-flags.enabled', true);
    }

    /**
     * Has the backing table gone missing?
     *
     * Deploy ordering, the same hazard `Workspace::hasMorningConnections()`
     * guards against and for the same reason: this class is reached from
     * `FormIntegration::getAllIntegrations()`, which sits on the form
     * submission path and the integration configuration API, and new code can
     * be serving traffic before its migrations have run. Unguarded, that
     * window is a 500 on every submission — and because `Cache::remember`
     * stores nothing when its callback throws, it would keep throwing rather
     * than settling.
     *
     * Recognised by catching the failure rather than by probing the schema up
     * front, because a probe would cost a round trip on every request forever
     * to guard a window measured in seconds.
     */
    private static function tableIsMissing(): bool
    {
        return self::memo()->offsetExists('missing');
    }

    /**
     * Does this failure mean the table is not there, as opposed to a fault
     * worth surfacing?
     *
     * Classified from the driver's SQLSTATE rather than by re-querying
     * `Schema::hasTable()`. A second query would be wrong on PostgreSQL, where
     * a failed statement aborts the surrounding transaction and every later
     * command in it returns `25P02` — so the probe would throw, escape this
     * handler, and defeat the guard on the very driver this deployment
     * defaults to. `PlanPolicy` is reached from inside `DB::transaction` on
     * the form duplicate and move-workspace paths, so that is reachable rather
     * than theoretical.
     */
    private static function isMissingTableError(QueryException $exception): bool
    {
        $sqlState = $exception->errorInfo[0] ?? null;

        // 42P01: PostgreSQL undefined_table. 42S02: MySQL base table not found.
        if (in_array($sqlState, ['42P01', '42S02'], true)) {
            return true;
        }

        // SQLite reports HY000 for nearly everything and only distinguishes in
        // the message. Matched against this table by name rather than on "no
        // such table" alone, so a missing `cache` table — reachable when the
        // cache store is the database — cannot be read as this one.
        return $sqlState === 'HY000'
            && str_contains($exception->getMessage(), 'no such table: ' . (new UserFeatureFlag())->getTable());
    }

    /**
     * This request's memo.
     *
     * A *scoped* container binding, so a long-lived `queue:work` worker cannot
     * serve a stale answer — `QueueServiceProvider` forgets scoped instances
     * between jobs — while a single request resolves the install-wide grant
     * set once instead of on every entitlement question.
     */
    private static function memo(): \ArrayObject
    {
        app()->scopedIf(self::REQUEST_MEMO, fn () => new \ArrayObject());

        return app()->make(self::REQUEST_MEMO);
    }

    /**
     * The declared registry, keyed by flag. Entries are normalized so callers
     * never have to null-check the optional metadata.
     *
     * @return array<string, array{key: string, label: string, description: string, plan_feature: ?string, deployment_flag: ?string, dangerous: bool}>
     */
    public static function definitions(): array
    {
        $definitions = [];

        foreach ((array) config('feature-flags.flags', []) as $key => $definition) {
            if (!is_string($key) || $key === '') {
                continue;
            }

            $definition = (array) $definition;

            $definitions[$key] = [
                'key' => $key,
                'label' => (string) ($definition['label'] ?? $key),
                'description' => (string) ($definition['description'] ?? ''),
                'plan_feature' => $definition['plan_feature'] ?? null,
                'deployment_flag' => $definition['deployment_flag'] ?? null,
                'dangerous' => (bool) ($definition['dangerous'] ?? false),
            ];
        }

        return $definitions;
    }

    public static function isKnown(string $flag): bool
    {
        return array_key_exists($flag, self::definitions());
    }

    /**
     * @return array<int, string>
     */
    public static function knownKeys(): array
    {
        return array_keys(self::definitions());
    }

    /**
     * The enabled flags held by one user, filtered to the registry.
     *
     * Cached on the user model alongside `plan_tier` and friends, so the
     * repeated entitlement checks a single request performs cost one lookup.
     * Writes call `forget()` on the same attribute, so a toggle takes effect
     * on the operator's very next request rather than after a TTL.
     *
     * @return array<int, string>
     */
    public static function forUser(User $user): array
    {
        if (($scope = app(NativeEntitlementRoots::class)->current()) !== null) {
            return $scope->userFlags($user->id);
        }
        if (!self::systemEnabled() || self::tableIsMissing()) {
            return [];
        }

        $stored = $user->remember('feature_flags', self::MODEL_CACHE_TTL, function () use ($user): array {
            return UserFeatureFlag::query()
                ->where('user_id', $user->id)
                ->enabled()
                ->pluck('flag')
                ->all();
        });

        // Filtered *after* the cache so retiring a registry entry takes effect
        // immediately instead of waiting for every cached list to expire.
        return array_values(array_intersect((array) $stored, self::knownKeys()));
    }

    public static function userHas(User $user, string $flag): bool
    {
        return self::isKnown($flag) && in_array($flag, self::forUser($user), true);
    }

    /**
     * The enabled flags a workspace inherits.
     *
     * A workspace inherits from its admin owners, mirroring how
     * `PlanPolicy::resolveWorkspaceTier()` already resolves entitlement: the
     * workspace gets the best of what its owners hold. Members without the
     * admin role contribute nothing, so adding a flagged collaborator to
     * someone else's workspace cannot quietly unlock a paid capability there.
     *
     * Unlike `forUser()` this is deliberately *not* cached across requests.
     * A workspace's answer depends on rows belonging to other models — its
     * owners, and its membership list — so there is no single save that can
     * invalidate it, and `forget()` only reaches the one PHP instance it is
     * called on. Nothing flushes a workspace's cache when a member is
     * detached (`WorkspaceUserController::detachMember` does not), so a
     * cached answer would keep a removed owner's grant alive for the whole
     * TTL — for the first flag, that means issuing fiscal documents that
     * cannot be voided, on the credentials of a workspace whose admin just
     * left.
     *
     * Paying that per request only works because the query is kept off the
     * common paths entirely:
     *
     *  - the install-wide grant set is cached, so an install where nobody
     *    holds a flag never reaches the database here at all;
     *  - callers asking about one feature short-circuit before this when no
     *    live flag maps to it (see `workspaceGrantsPlanFeature()`), which is
     *    every feature but the granted one;
     *  - knowing *which* users hold *which* flags up front reduces the
     *    remaining work to a single narrow pivot read — "is any of these few
     *    accounts an admin of this workspace" — with no second lookup to find
     *    out what they hold;
     *  - and the result is memoised on the instance for the several gates
     *    that ask during one render.
     *
     * @return array<int, string>
     */
    public static function forWorkspace(Workspace $workspace): array
    {
        if (($scope = app(NativeEntitlementRoots::class)->current()) !== null) {
            return $scope->workspaceFlags($workspace->id);
        }
        // Cheap, cached, and invalidated on every write: if no account holds
        // any flag, no workspace can inherit one.
        $usersByFlag = self::flagHolders();

        if ($usersByFlag === []) {
            return [];
        }

        $flaggedUserIds = self::flaggedUserIds();

        $flags = $workspace->remember('feature_flags', 0, function () use ($workspace, $usersByFlag, $flaggedUserIds): array {
            // Narrowed by the flagged set before it touches the pivot, so this
            // reads a handful of rows by index instead of assembling every
            // owner of the workspace to discard almost all of them.
            $ownerIds = $workspace->relationLoaded('users')
                ? $workspace->users
                    ->where('pivot.role', 'admin')
                    ->pluck('id')
                    ->intersect($flaggedUserIds)
                : $workspace->owners()
                    ->whereIn('users.id', $flaggedUserIds)
                    ->pluck('users.id');

            if ($ownerIds->isEmpty()) {
                return [];
            }

            $ownerIds = array_map('intval', $ownerIds->all());

            // Resolved from the cached map rather than a second query: the
            // holders of each flag are already known, so all that is left is
            // an intersection.
            return array_values(array_keys(array_filter(
                $usersByFlag,
                static fn (array $holders): bool => array_intersect($holders, $ownerIds) !== [],
            )));
        });

        return array_values(array_intersect((array) $flags, self::knownKeys()));
    }

    public static function workspaceHas(Workspace $workspace, string $flag): bool
    {
        return self::isKnown($flag) && in_array($flag, self::forWorkspace($workspace), true);
    }

    /**
     * Does any flag held by this workspace grant the given plan feature?
     *
     * This is the hook PlanPolicy calls, which is why every downstream gate —
     * the server-side asserts, the `features` map on WorkspaceResource, the
     * upgrade prompts — inherits override support without knowing this class
     * exists.
     */
    public static function workspaceGrantsPlanFeature(Workspace $workspace, string $planFeature): bool
    {
        if ($planFeature === '' || !self::systemEnabled()) {
            return false;
        }

        // Does any flag that is live *somewhere on this install* even map to
        // this feature? Almost never — one flag is live and it grants one
        // feature, while this is asked for every feature on the plan matrix,
        // on paths as hot as rendering a public form. Answering from the
        // cached active set keeps all of those at zero queries.
        if (!in_array($planFeature, self::activePlanFeatures(), true)) {
            return false;
        }

        $definitions = self::definitions();

        foreach (self::forWorkspace($workspace) as $flag) {
            if (($definitions[$flag]['plan_feature'] ?? null) === $planFeature) {
                return true;
            }
        }

        return false;
    }

    /**
     * Does any flag held by this user grant the given plan feature?
     *
     * The user-scoped twin of `workspaceGrantsPlanFeature()`, for gates that
     * run before a workspace is known. Same short-circuit, same reasoning: the
     * cached install-wide grant set answers "no" without a query for every
     * feature no live flag maps to, which is nearly all of them.
     */
    public static function userGrantsPlanFeature(User $user, string $planFeature): bool
    {
        if ($planFeature === '' || !self::systemEnabled()) {
            return false;
        }

        if (!in_array($planFeature, self::activePlanFeatures(), true)) {
            return false;
        }

        $definitions = self::definitions();

        foreach (self::forUser($user) as $flag) {
            if (($definitions[$flag]['plan_feature'] ?? null) === $planFeature) {
                return true;
            }
        }

        return false;
    }

    /**
     * The plan features granted to this workspace purely by account flags.
     *
     * Separate from `workspaceGrantsPlanFeature()` so the resource layer can
     * fold every override into the feature map in one pass instead of probing
     * it key by key.
     *
     * @return array<int, string>
     */
    public static function planFeaturesForWorkspace(Workspace $workspace): array
    {
        if (!self::systemEnabled() || self::activePlanFeatures() === []) {
            return [];
        }

        $definitions = self::definitions();
        $features = [];

        foreach (self::forWorkspace($workspace) as $flag) {
            $feature = $definitions[$flag]['plan_feature'] ?? null;
            if (is_string($feature) && $feature !== '') {
                $features[] = $feature;
            }
        }

        return array_values(array_unique($features));
    }

    /**
     * The plan features that some live flag on this install can grant.
     *
     * Derived from the cached active set, so it costs no query. It is what
     * lets a per-feature gate answer "no" without asking the database which
     * flags a particular workspace holds.
     *
     * @return array<int, string>
     */
    public static function activePlanFeatures(): array
    {
        $definitions = self::definitions();
        $features = [];

        foreach (self::activeKeys() as $flag) {
            $feature = $definitions[$flag]['plan_feature'] ?? null;
            if (is_string($feature) && $feature !== '') {
                $features[] = $feature;
            }
        }

        return array_values(array_unique($features));
    }

    /**
     * Is a deployment-level config switch overridden for *someone* on this
     * install?
     *
     * Answers the integration registry's question, which has no user context:
     * an entry gated behind an off deployment flag must survive registry
     * filtering when at least one account is entitled to it, or the per-user
     * gates downstream would never get the chance to run. Being permissive
     * here is safe precisely because it is not the enforcement point — the
     * per-workspace `assertAvailable()` gates still decide who may act.
     */
    public static function deploymentFlagOverridden(string $configKey): bool
    {
        if ($configKey === '' || !self::systemEnabled()) {
            return false;
        }

        $candidates = [];
        foreach (self::definitions() as $key => $definition) {
            if (($definition['deployment_flag'] ?? null) === $configKey) {
                $candidates[] = $key;
            }
        }

        if ($candidates === []) {
            return false;
        }

        return array_intersect($candidates, self::activeKeys()) !== [];
    }

    /**
     * Flags enabled for at least one user on this install.
     *
     * @return array<int, string>
     */
    public static function activeKeys(): array
    {
        if (($scope = app(NativeEntitlementRoots::class)->current()) !== null) {
            return $scope->activeFlags();
        }

        return array_keys(self::flagHolders());
    }

    /**
     * Who holds each live flag, keyed by flag and filtered to the registry.
     *
     * The whole grant list, which is small by construction: these are
     * per-customer exceptions written one toggle at a time from a support
     * panel, not a per-user setting. Keeping it in one cache entry is what
     * lets `forWorkspace()` answer with a single pivot read instead of a join
     * plus a second lookup.
     *
     * @return array<string, array<int, int>>
     */
    public static function flagHolders(): array
    {
        if (app(NativeEntitlementRoots::class)->current() !== null) {
            throw new EntitlementException(EntitlementFailure::UndeclaredRead);
        }

        return array_intersect_key(self::activeSet(), array_flip(self::knownKeys()));
    }

    /**
     * The users holding at least one enabled flag.
     *
     * @return array<int, int>
     */
    public static function flaggedUserIds(): array
    {
        $ids = [];

        foreach (self::flagHolders() as $holders) {
            foreach ($holders as $id) {
                $ids[$id] = true;
            }
        }

        return array_keys($ids);
    }

    /**
     * The install-wide "who holds what" summary, resolved in one query.
     *
     * One entry rather than one per flag so the parts cannot disagree: a
     * reader that saw a live flag but an empty holder list would conclude no
     * workspace inherits it, and silently close a capability that is in fact
     * granted.
     *
     * @return array<string, array<int, int>>
     */
    private static function activeSet(): array
    {
        if (!self::systemEnabled() || self::tableIsMissing()) {
            return [];
        }

        $memo = self::memo();

        // `Cache::remember()` reads the store on every call, and this is asked
        // several times per entitlement question — which `FormResource` then
        // asks once per form. Left unmemoised it multiplies cache round trips
        // (and, with `sentry.tracing.cache` on, spans) by the size of a forms
        // list, the exact regression `CachesAttributes` was written to undo.
        if ($memo->offsetExists('set')) {
            return $memo['set'];
        }

        $ttl = (int) config('feature-flags.cache_ttl_seconds', 300);

        try {
            $set = Cache::remember(self::ACTIVE_HOLDERS_CACHE, max($ttl, 1), function (): array {
                return UserFeatureFlag::query()
                    ->enabled()
                    ->get(['flag', 'user_id'])
                    ->groupBy('flag')
                    ->map(fn ($rows): array => $rows->pluck('user_id')->map(fn ($id): int => (int) $id)->unique()->values()->all())
                    ->all();
            });
        } catch (QueryException $exception) {
            // Only the deploy window is tolerated. Any other database failure
            // is a real fault and must not be turned into "nobody holds a
            // flag", which would silently close granted capabilities.
            if (!self::isMissingTableError($exception)) {
                throw $exception;
            }

            $memo['missing'] = true;

            return [];
        }

        $normalized = [];
        foreach ((array) $set as $flag => $holders) {
            if (!is_string($flag) || !is_array($holders)) {
                continue;
            }

            $normalized[$flag] = array_values(array_map('intval', $holders));
        }

        $memo['set'] = $normalized;

        return $normalized;
    }

    /**
     * Switch a flag on or off for a user.
     *
     * Returns the stored row. The caller is responsible for authorization and
     * for writing the audit entry — this class deliberately knows nothing
     * about who is allowed to call it.
     */
    public static function set(User $user, string $flag, bool $enabled, ?User $actor = null, ?string $note = null): UserFeatureFlag
    {
        if (!self::isKnown($flag)) {
            throw new UnknownFeatureFlagException($flag);
        }

        return app(NativeEntitlementChanges::class)->featureFlag(
            $user->id,
            $flag,
            $actor?->id,
            function () use ($user, $flag, $enabled, $actor, $note): UserFeatureFlag {
                $assignment = UserFeatureFlag::query()->updateOrCreate(
                    ['user_id' => $user->id, 'flag' => $flag],
                    [
                        'enabled' => $enabled,
                        'note' => $note !== null && trim($note) !== '' ? mb_substr(trim($note), 0, 255) : null,
                        'granted_by' => $actor?->id,
                    ],
                );
                app(NativeEntitlementChanges::class)->defer(static fn () => self::invalidate($user));

                return $assignment;
            },
        );
    }

    /**
     * Every registry flag with this user's current state, in registry order.
     * Shaped for the admin panel, which renders the full list rather than only
     * what is switched on — an operator needs to see what they *could* grant.
     *
     * @return array<int, array<string, mixed>>
     */
    public static function stateForUser(User $user): array
    {
        $assignments = UserFeatureFlag::query()
            ->where('user_id', $user->id)
            ->with('grantedBy:id,name,email')
            ->get()
            ->keyBy('flag');

        $state = [];

        foreach (self::definitions() as $key => $definition) {
            /** @var UserFeatureFlag|null $assignment */
            $assignment = $assignments->get($key);
            $enabled = (bool) ($assignment?->enabled);

            $state[] = [
                'key' => $key,
                'label' => $definition['label'],
                'description' => $definition['description'],
                'dangerous' => $definition['dangerous'],
                // A grant is meaningless while the master switch is off, and
                // an operator staring at an "on" toggle that does nothing is
                // exactly the confusion this field exists to prevent.
                'enabled' => $enabled,
                'effective' => $enabled && self::systemEnabled(),
                'note' => $assignment?->note,
                'granted_by' => $assignment?->grantedBy
                    ? ['id' => $assignment->grantedBy->id, 'name' => $assignment->grantedBy->name]
                    : null,
                'updated_at' => optional($assignment?->updated_at)?->toIso8601String(),
            ];
        }

        return $state;
    }

    /**
     * Drop every cached answer a write could have invalidated.
     *
     * Two stored entries, because those are the only two that outlive the
     * request: the install-wide grant map, and this user's own list. Workspace
     * inheritance is resolved fresh each request (see `forWorkspace()`), so a
     * toggle reaches every workspace the moment the install-wide map is
     * dropped — no per-workspace sweep, which also means no unbounded loop for
     * an account that owns hundreds of workspaces.
     *
     * The request memo goes too. Without that the operator who just wrote the
     * grant would keep reading the pre-write map for the rest of their own
     * request, and the response confirming the change would be built from the
     * state before it.
     */
    public static function invalidate(User $user): void
    {
        Cache::forget(self::ACTIVE_HOLDERS_CACHE);

        $memo = self::memo();
        unset($memo['set']);

        $user->forget('feature_flags');
    }
}
