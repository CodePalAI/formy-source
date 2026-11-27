<?php

namespace App\Service\Plans;

use App\Models\User;
use App\Models\Workspace;
use App\Service\Auth\AuthorizationRevision;
use App\Service\Auth\UserAuthorizationLock;
use App\Service\Enterprise\EnterpriseContracts;
use Closure;
use Illuminate\Database\Connection;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Facades\DB;
use stdClass;
use WeakMap;

/**
 * Native writer serialization and history, not delegated execution authority.
 *
 * It also enforces the entitlement write freeze (NativeEntitlementFreeze): a
 * write that targets a billing table or an account flag is refused before it
 * starts, and any other write is rolled back if it changed a billing or
 * entitlement fact after all, so no path around the edge checks can write one.
 */
final class NativeEntitlementChanges
{
    /** The tables whose rows are billing and entitlement facts. */
    private const BILLING_TABLES = ['customers', 'subscriptions', 'subscription_items', 'licenses', 'user_feature_flags'];

    /** @var WeakMap<Connection, stdClass> */
    private WeakMap $frames;

    public function __construct(
        private readonly UserAuthorizationLock $users,
        private readonly NativeEntitlementState $state,
        private readonly EntitlementLimits $limits,
    ) {
        $this->frames = new WeakMap();
    }

    public function run(
        array $userIds,
        array $workspaceIds,
        Closure $write,
        bool $globalFlags = false,
        array $keyChangeUserIds = [],
    ): mixed {
        return $this->execute(fn () => [
            'users' => $userIds, 'workspaces' => $workspaceIds,
            'global' => $globalFlags, 'strong' => $keyChangeUserIds, 'record' => null,
            'billing' => $globalFlags,
        ], $write);
    }

    public function record(Model $model, Closure $write): mixed
    {
        if ($model->getConnection() !== DB::connection()) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }

        $nested = isset($this->frames[DB::connection()]);
        try {
            return $this->execute(fn () => $this->modelTargets($model), $write, vetoOnFalse: true);
        } catch (NativeEntitlementWriteCancelled $exception) {
            if ($nested) {
                throw $exception;
            }

            return false;
        }
    }

    public function forModel(Model $model, Closure $write): mixed
    {
        if ($model->getConnection() !== DB::connection()) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }

        return $this->execute(fn () => $this->modelTargets($model), $write);
    }

    public function featureFlag(int $userId, string $flag, ?int $grantorId, Closure $write): mixed
    {
        return $this->execute(function () use ($userId, $flag, $grantorId): array {
            $current = DB::table('user_feature_flags')->where('user_id', $userId)->where('flag', $flag)
                ->first(['id', 'granted_by']);

            return [
                'users' => array_values(array_filter([$userId, $grantorId, $current?->granted_by], fn ($id) => $id !== null)),
                'workspaces' => [], 'global' => true, 'strong' => [],
                'record' => [$current?->id, $current?->granted_by], 'billing' => true,
            ];
        }, $write);
    }

    public function assertUserIfActive(int $id, bool $keyChange): void
    {
        $frame = $this->frames[DB::connection()] ?? null;
        if ($frame !== null) {
            $this->assertFrame($frame);
        }
        if ($frame !== null && (! in_array($id, $frame->users, true)
            || ($keyChange && ! in_array($id, $frame->strong, true)))) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
    }

    public function assertCreating(Model $model): void
    {
        if (app(NativeEntitlementRoots::class)->current() !== null
            || ($model->getConnection() !== DB::connection() && count($this->frames) !== 0)) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
        $frame = $this->frames[$model->getConnection()] ?? null;
        if ($frame !== null) {
            $this->assertFrame($frame);
            $users = $model->getTable() === 'users';
            if (count($users ? $frame->users : $frame->workspaces)
                >= $this->limits->get($users ? 'max_user_roots' : 'max_workspace_roots')) {
                throw new EntitlementException(EntitlementFailure::LimitExceeded);
            }
        }
    }

    public function created(Model $model): void
    {
        $frame = $this->frames[$model->getConnection()] ?? null;
        if ($frame === null || ! $model->wasRecentlyCreated || ! $model->exists) {
            return;
        }
        $this->assertFrame($frame);
        if ($model->getTable() === 'users') {
            $frame->users = $this->ids([...$frame->users, $model->getKey()], 'max_user_roots');
            $frame->strong[] = $model->getKey();
            $frame->newUsers[$model->getKey()] = DB::transactionLevel();
        } elseif ($model->getTable() === 'workspaces') {
            $frame->workspaces = $this->ids([...$frame->workspaces, $model->getKey()], 'max_workspace_roots');
            $frame->newWorkspaces[$model->getKey()] = DB::transactionLevel();
        }
    }

    public function transactionEnded(Connection $connection, bool $rolledBack): void
    {
        $frame = $this->frames[$connection] ?? null;
        if ($frame === null) {
            return;
        }
        $level = $connection->transactionLevel();
        if ($level < $frame->level) {
            unset($this->frames[$connection]);

            return;
        }
        foreach (['newUsers' => 'users', 'newWorkspaces' => 'workspaces'] as $born => $roots) {
            foreach ($frame->{$born} as $id => $depth) {
                if ($depth <= $level) {
                    continue;
                }
                if ($rolledBack) {
                    unset($frame->{$born}[$id]);
                    $frame->{$roots} = array_values(array_diff($frame->{$roots}, [$id]));
                    if ($roots === 'users') {
                        $frame->strong = array_values(array_diff($frame->strong, [$id]));
                    }
                } else {
                    $frame->{$born}[$id] = $level;
                }
            }
        }
    }

    public function defer(Closure $afterCommit): void
    {
        DB::afterCommit($afterCommit);
    }

    private function execute(Closure $discover, Closure $write, bool $vetoOnFalse = false): mixed
    {
        if (app(NativeEntitlementRoots::class)->current() !== null) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
        $connection = DB::connection();
        $frame = $this->frames[$connection] ?? null;
        if ($frame === null && count($this->frames) !== 0) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
        if ($frame !== null) {
            $this->assertFrame($frame);
            $spec = $this->normalize($discover());
            if (array_diff($spec['users'], $frame->users) !== []
                || array_diff($spec['workspaces'], $frame->workspaces) !== []
                || array_diff($spec['strong'], $frame->strong) !== []
                || ($spec['global'] && ! $frame->global)) {
                throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
            }
            if ($frame->frozen !== null && $spec['billing']) {
                throw new EntitlementWritesFrozen($frame->frozen);
            }
            return $connection->transaction(function () use ($spec, $write, $frame, $vetoOnFalse): mixed {
                $before = $this->snapshot($spec['users'], $spec['workspaces']);
                $result = $write();
                if ($vetoOnFalse && $result === false) {
                    throw new NativeEntitlementWriteCancelled();
                }
                $this->assertFrame($frame);
                $this->recordHistory($before, $this->snapshot($spec['users'], $spec['workspaces']), $frame);

                return $result;
            });
        }
        $outer = $connection->transactionLevel();
        if ($outer > 0 && config('native-entitlements.authority_generation') === EntitlementProfile::WRITER_GENERATION) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
        for ($attempt = 0; $attempt < 3; $attempt++) {
            $spec = $this->normalize($discover());
            $members = $this->ownerUsers($spec['workspaces']);
            $ids = $this->ids([...$spec['users'], ...$members], 'max_user_roots');
            $started = false;
            try {
                return $connection->transaction(function () use ($connection, $spec, $members, $ids, $discover, $write, $vetoOnFalse, &$started): mixed {
                    foreach ($ids as $id) {
                        try {
                            $this->users->acquire($id, in_array($id, $spec['strong'], true));
                        } catch (ModelNotFoundException) {
                            throw new EntitlementException(EntitlementFailure::PrefixChanged);
                        }
                    }
                    // Stable for the whole write: changing the freeze needs this
                    // row FOR UPDATE, which waits for this transaction.
                    $frozen = NativeEntitlementFreeze::untilIn($this->state->lock($spec['global']));
                    if ($frozen !== null && $spec['billing']) {
                        throw new EntitlementWritesFrozen($frozen);
                    }
                    DB::table('workspaces')->whereIn('id', $spec['workspaces'])->orderBy('id')->lockForUpdate()->get(['id']);
                    if ($spec !== $this->normalize($discover()) || $members !== $this->ownerUsers($spec['workspaces'])) {
                        throw new EntitlementException(EntitlementFailure::PrefixChanged);
                    }
                    $frame = (object) [
                        'users' => $ids, 'workspaces' => $spec['workspaces'],
                        'global' => $spec['global'], 'strong' => $spec['strong'],
                        'level' => $connection->transactionLevel(), 'pdo' => $connection->getPdo(),
                        'newUsers' => [], 'newWorkspaces' => [], 'frozen' => $frozen,
                    ];
                    $before = $this->snapshot($ids, $spec['workspaces']);
                    $this->frames[$connection] = $frame;
                    $changedUsers = [];
                    $touchedWorkspaces = [];
                    DB::afterCommit(static function () use (&$changedUsers, &$touchedWorkspaces): void {
                        foreach ($changedUsers as $id) {
                            User::find($id)?->flushCache();
                        }
                        foreach ($touchedWorkspaces as $id) {
                            Workspace::find($id)?->flush();
                        }
                    });
                    try {
                        $started = true;
                        $result = $write();
                        if ($vetoOnFalse && $result === false) {
                            throw new NativeEntitlementWriteCancelled();
                        }
                        $this->assertFrame($frame);
                        $after = $this->snapshot($frame->users, $frame->workspaces);
                        if ($frozen !== null && $this->billingChanged($before, $after)) {
                            throw new EntitlementWritesFrozen($frozen);
                        }
                        $changedUsers = $this->recordHistory($before, $after, $frame);
                        $touchedWorkspaces = $frame->workspaces;

                        return $result;
                    } finally {
                        unset($this->frames[$connection]);
                    }
                });
            } catch (EntitlementException $exception) {
                if ($started || $outer > 0 || $exception->failure !== EntitlementFailure::PrefixChanged) {
                    throw $exception;
                }
            }
        }

        throw new EntitlementException(EntitlementFailure::PrefixChanged);
    }

    private function assertFrame(stdClass $frame): void
    {
        $connection = DB::connection();
        if (($this->frames[$connection] ?? null) !== $frame
            || $connection->transactionLevel() < $frame->level || $connection->getPdo() !== $frame->pdo) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
    }

    private function normalize(array $spec): array
    {
        $spec['users'] = $this->ids($spec['users'], 'max_user_roots');
        $spec['workspaces'] = $this->ids($spec['workspaces'], 'max_workspace_roots');
        $spec['strong'] = $this->ids($spec['strong'], 'max_user_roots');
        if (array_diff($spec['strong'], $spec['users']) !== []) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }

        return $spec;
    }

    private function ids(array $ids, string $limit): array
    {
        $unique = [];
        foreach ($ids as $id) {
            if (is_string($id) && ctype_digit($id) && strlen($id) <= 16) {
                $id = (int) $id;
            }
            if (! EntitlementReadSet::identifier($id)) {
                throw new EntitlementException(EntitlementFailure::InvalidReadSet);
            }
            $unique[$id] = true;
        }
        $ids = array_keys($unique);
        if (count($ids) > $this->limits->get($limit)) {
            throw new EntitlementException(EntitlementFailure::LimitExceeded);
        }
        sort($ids, SORT_NUMERIC);

        return $ids;
    }

    private function ownerUsers(array $workspaceIds): array
    {
        $rows = DB::table('user_workspace')->whereIn('workspace_id', $workspaceIds)->where('role', 'admin')
            ->distinct()->orderBy('user_id')->limit($this->limits->get('max_user_roots') + 1)->pluck('user_id')->all();

        return $this->ids($rows, 'max_user_roots');
    }

    private function modelTargets(Model $model): array
    {
        $table = $model->getTable();
        $current = $model->exists
            ? (array) DB::table($table)->where($model->getKeyName(), $model->getRawOriginal($model->getKeyName()))->first()
            : [];
        $next = array_replace($current, $model->getDirty());
        $users = [];
        $workspaces = [];
        $record = [];
        foreach ([$current, $next] as $row) {
            if ($row === []) {
                continue;
            }
            if (in_array($table, ['customers', 'subscriptions'], true)) {
                $record[] = [$row['billable_type'] ?? null, $row['billable_id'] ?? null];
                if (($row['billable_type'] ?? null) === (new User())->getMorphClass()) {
                    $users[] = $row['billable_id'];
                }
            } elseif ($table === 'subscription_items') {
                $subscription = DB::table('subscriptions')->where('id', $row['subscription_id'])->first();
                $record[] = [$row['subscription_id'], $subscription?->billable_type, $subscription?->billable_id];
                if ($subscription?->billable_type === (new User())->getMorphClass()) {
                    $users[] = $subscription->billable_id;
                }
            } elseif (in_array($table, ['licenses', 'user_feature_flags', 'user_workspace'], true)) {
                $record[] = [$row['user_id'] ?? null, $row['workspace_id'] ?? null];
                if (($row['user_id'] ?? null) !== null) {
                    $users[] = $row['user_id'];
                }
                if ($table === 'user_workspace') {
                    $workspaces[] = $row['workspace_id'];
                }
                if ($table === 'user_feature_flags' && ($row['granted_by'] ?? null) !== null) {
                    $users[] = $row['granted_by'];
                    $record[] = ['grantor', $row['granted_by']];
                }
            } elseif ($table === 'users') {
                $users[] = $row['id'];
                $record[] = [$row['id']];
            } else {
                throw new EntitlementException(EntitlementFailure::Unavailable);
            }
        }

        if (in_array($table, ['customers', 'subscriptions', 'subscription_items', 'licenses'], true)) {
            $users = DB::table('users')->whereIn('id', $users)->orderBy('id')->pluck('id')->all();
        }

        return [
            'users' => $users, 'workspaces' => $workspaces,
            'global' => $table === 'user_feature_flags',
            'strong' => $table === 'users' && $model->isDirty('email') ? [$model->getKey()] : [],
            'record' => $record,
            'billing' => in_array($table, self::BILLING_TABLES, true),
        ];
    }

    private function snapshot(array $userIds, array $workspaceIds): array
    {
        $remaining = $this->limits->get('max_fact_rows');
        $morph = (new User())->getMorphClass();
        $users = DB::table('users')->whereIn('id', $userIds)->orderBy('id')->get(['id', 'email', 'entitlement_revision'])->keyBy('id');
        $customers = $this->rows('customers', fn ($q) => $q->where('billable_type', $morph)->whereIn('billable_id', $userIds), $remaining);
        $subscriptions = $this->rows('subscriptions', fn ($q) => $q->where('billable_type', $morph)->whereIn('billable_id', $userIds), $remaining);
        $items = $this->rows('subscription_items', fn ($q) => $q->whereIn('subscription_id', array_column($subscriptions, 'id')), $remaining);
        $licenses = $this->rows('licenses', fn ($q) => $q->whereIn('user_id', $userIds), $remaining);
        $flags = $this->rows('user_feature_flags', fn ($q) => $q->whereIn('user_id', $userIds), $remaining);
        $memberships = $this->rows('user_workspace', fn ($q) => $q->whereIn('user_id', $userIds), $remaining);
        $result = ['users' => [], 'workspaces' => [], 'flags' => [], 'global_revision' => DB::table('native_entitlement_policy_state')->where('id', 1)->value('global_flag_revision')];
        foreach ($userIds as $id) {
            $userSubscriptions = array_values(array_filter($subscriptions, fn ($row) => $row['billable_id'] === $id));
            $subscriptionIds = array_column($userSubscriptions, 'id');
            $userFlags = array_values(array_filter($flags, fn ($row) => $row['user_id'] === $id));
            $value = [
                'email' => $users[$id]->email ?? null,
                'customers' => array_values(array_filter($customers, fn ($row) => $row['billable_id'] === $id)),
                'subscriptions' => $userSubscriptions,
                'items' => array_values(array_filter($items, fn ($row) => in_array($row['subscription_id'], $subscriptionIds, true))),
                'licenses' => array_values(array_filter($licenses, fn ($row) => $row['user_id'] === $id)),
                'flags' => $userFlags,
                'memberships' => array_values(array_filter($memberships, fn ($row) => $row['user_id'] === $id)),
            ];
            $result['users'][$id] = [
                'hash' => $this->digest($value), 'revision' => $users[$id]->entitlement_revision ?? null,
                'billing' => $this->billingDigest($value),
            ];
            if ($userFlags !== []) {
                $result['flags'][$id] = $this->digest($userFlags);
            }
        }
        $workspaceRows = DB::table('workspaces')->whereIn('id', $workspaceIds)->orderBy('id')->pluck('entitlement_revision', 'id')->all();
        $ownerRows = $this->rows('user_workspace', fn ($q) => $q->whereIn('workspace_id', $workspaceIds)->where('role', 'admin'), $remaining);
        // An enterprise contract decides the tier and features of the
        // workspaces linked to its customer, so its link and dates are facts too.
        $enterprise = EnterpriseContracts::entitlementFacts(DB::connection(), $workspaceIds);
        foreach ($workspaceIds as $id) {
            $owners = array_values(array_filter($ownerRows, fn ($row) => $row['workspace_id'] === $id));
            $result['workspaces'][$id] = [
                'hash' => $this->digest(isset($enterprise[$id]) ? [$owners, $enterprise[$id]] : $owners),
                'revision' => $workspaceRows[$id] ?? null,
                'billing' => $this->digest([$enterprise[$id] ?? null]),
            ];
        }

        return $result;
    }

    private function rows(string $table, Closure $scope, int &$remaining): array
    {
        $query = $scope(DB::table($table));
        $rows = $query->orderBy('id')->limit($remaining + 1)->get();
        if ($rows->count() > $remaining) {
            throw new EntitlementException(EntitlementFailure::LimitExceeded);
        }
        $remaining -= $rows->count();
        $values = [];
        foreach ($rows as $row) {
            $value = (array) $row;
            unset($value['updated_at']);
            if ($table === 'customers') {
                $value = array_intersect_key($value, array_flip(['id', 'billable_type', 'billable_id', 'trial_ends_at']));
            } elseif ($table === 'licenses') {
                $meta = $value['meta'] === null ? null : json_decode($value['meta'], true, 32, JSON_THROW_ON_ERROR);
                $value = ['id' => $value['id'], 'user_id' => $value['user_id'], 'status' => $value['status'], 'tier' => $meta['tier'] ?? null];
            } elseif ($table === 'user_feature_flags') {
                $value = array_intersect_key($value, array_flip(['id', 'user_id', 'flag', 'enabled']));
            } elseif ($table === 'subscriptions') {
                foreach (array_keys($value) as $key) {
                    if (str_starts_with($key, 'past_due_') || in_array($key, ['last_payment_failure_at', 'paddle_status_updated_at'], true)) {
                        unset($value[$key]);
                    }
                }
            }
            $values[] = $value;
        }

        return $values;
    }

    /** The billing and entitlement facts of one user, without identity or memberships. */
    private function billingDigest(array $value): string
    {
        return $this->digest([$value['customers'], $value['subscriptions'], $value['items'], $value['licenses'], $value['flags']]);
    }

    /**
     * Whether a write changed any billing or entitlement fact: a user's
     * billing rows or flags, a workspace's enterprise contract, or an account
     * flag anywhere. A user or workspace the write created had none before.
     */
    private function billingChanged(array $before, array $after): bool
    {
        $none = [
            'users' => $this->billingDigest(['customers' => [], 'subscriptions' => [], 'items' => [], 'licenses' => [], 'flags' => []]),
            'workspaces' => $this->digest([null]),
        ];
        foreach (['users', 'workspaces'] as $kind) {
            foreach ($after[$kind] as $id => $current) {
                if (($before[$kind][$id]['billing'] ?? $none[$kind]) !== $current['billing']) {
                    return true;
                }
            }
            foreach ($before[$kind] as $id => $previous) {
                if (! isset($after[$kind][$id]) && $previous['billing'] !== $none[$kind]) {
                    return true;
                }
            }
        }

        return $before['flags'] !== $after['flags'];
    }

    private function recordHistory(array $before, array $after, stdClass $frame): array
    {
        $changed = [];
        foreach ($after['users'] as $id => $current) {
            if (($before['users'][$id]['hash'] ?? null) !== $current['hash']) {
                $changed[] = $id;
                if ($current['revision'] !== null && ($before['users'][$id]['revision'] ?? $current['revision']) === $current['revision']) {
                    $this->increment('users', $id, $current['revision']);
                }
            }
        }
        foreach ($after['workspaces'] as $id => $current) {
            if (($before['workspaces'][$id]['hash'] ?? null) !== $current['hash'] && $current['revision'] !== null
                && ($before['workspaces'][$id]['revision'] ?? $current['revision']) === $current['revision']) {
                $this->increment('workspaces', $id, $current['revision']);
            }
        }
        if ($before['flags'] !== $after['flags']) {
            if (! $frame->global) {
                throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
            }
            if ($before['global_revision'] === $after['global_revision']) {
                DB::table('native_entitlement_policy_state')->where('id', 1)->update([
                    'global_flag_revision' => AuthorizationRevision::next($after['global_revision']), 'updated_at' => now(),
                ]);
            }
        }

        return $changed;
    }

    private function increment(string $table, int $id, int $revision): void
    {
        if (DB::table($table)->where('id', $id)->where('entitlement_revision', $revision)
            ->update(['entitlement_revision' => AuthorizationRevision::next($revision)]) !== 1) {
            throw new EntitlementException(EntitlementFailure::HistoryChanged);
        }
    }

    private function digest(array $value): string
    {
        $json = json_encode($value, JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION);
        if (strlen($json) > 1048576) {
            throw new EntitlementException(EntitlementFailure::LimitExceeded);
        }

        return hash('sha256', $json);
    }
}
