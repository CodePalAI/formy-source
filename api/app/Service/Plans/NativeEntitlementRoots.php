<?php

namespace App\Service\Plans;

use App\Models\Forms\Form;
use App\Models\User;
use App\Service\Auth\AuthorizationRevision;
use App\Service\Auth\UserAuthorizationLock;
use App\Service\Forms\NativeFormInitializationFrame;
use Closure;
use Illuminate\Database\Connection;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Facades\DB;
use WeakMap;

final class NativeEntitlementRoots
{
    /** @var WeakMap<Connection, NativeEntitlementScope> */
    private WeakMap $scopes;

    public function __construct(
        private readonly UserAuthorizationLock $users,
        private readonly EntitlementLimits $limits,
        private readonly NativeEntitlementState $state,
    ) {
        $this->scopes = new WeakMap();
    }

    /** The work callback runs only after stable complete roots and native facts. */
    public function run(
        EntitlementReadSet $readSet,
        array $canonicalPrefixUserIds,
        Closure $work,
        ?EntitlementLifecycleLocks $lifecycle = null,
    ): mixed {
        $prefix = $this->prefix($canonicalPrefixUserIds);
        if (($active = $this->current()) !== null) {
            $active->assertReadSet($readSet);
            foreach ($prefix as $id) {
                $active->assertUser($id);
            }
            if ($lifecycle !== null && $active->lifecycleBinding() !== $lifecycle->binding()) {
                throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
            }

            return $work($active);
        }
        $connection = DB::connection();
        if ($connection->transactionLevel() !== 0) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
        for ($attempt = 0; $attempt < 3; $attempt++) {
            $plan = $this->discover($readSet, $prefix);
            $bodyStarted = false;
            try {
                return $connection->transaction(function () use ($plan, $prefix, $work, $lifecycle, $connection, &$bodyStarted): mixed {
                    foreach ($plan->userIds as $id) {
                        try {
                            $this->users->acquire($id);
                        } catch (ModelNotFoundException) {
                            throw new EntitlementException(EntitlementFailure::PrefixChanged);
                        }
                    }
                    $state = $this->state->lock();
                    $this->state->assertCurrentOrFrozen($state);
                    $binding = $lifecycle?->binding();
                    if ($binding !== null && ! preg_match('/\A[a-f0-9]{64}\z/', $binding)) {
                        throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
                    }
                    $lifecycle?->acquire();
                    DB::table('workspaces')->whereIn('id', array_keys($plan->workspaceRevisions))
                        ->orderBy('id')->lockForUpdate()->get(['id']);
                    Form::withTrashed()->whereKey(array_keys($plan->readSet->formWorkspaces))
                        ->orderBy('id')->lockForUpdate()->get(['id']);
                    if (! $plan->equals($this->discover($plan->readSet, $prefix))) {
                        throw new EntitlementException(EntitlementFailure::PrefixChanged);
                    }
                    $scope = new NativeEntitlementScope($connection, $plan, $state, $this->limits, $binding);
                    $this->scopes[$connection] = $scope;
                    try {
                        $scope->lockFacts();
                        $bodyStarted = true;
                        $result = $work($scope);
                        $scope->assertUnchanged();

                        return $result;
                    } finally {
                        $scope->close();
                        unset($this->scopes[$connection]);
                    }
                });
            } catch (EntitlementException $exception) {
                if ($bodyStarted || $exception->failure !== EntitlementFailure::PrefixChanged) {
                    throw $exception;
                }
            }
        }

        throw new EntitlementException(EntitlementFailure::PrefixChanged);
    }

    public function active(EntitlementReadSet $expected): NativeEntitlementScope
    {
        $scope = $this->current() ?? throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        $scope->assertReadSet($expected);

        return $scope;
    }

    public function current(): ?NativeEntitlementScope
    {
        $scope = $this->scopes[DB::connection()] ?? null;
        if ($scope === null && count($this->scopes) !== 0) {
            throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        }
        if ($scope !== null) {
            $scope->assertOpen();
        }

        return $scope;
    }

    public function transactionEnded(Connection $connection): void
    {
        $scope = $this->scopes[$connection] ?? null;
        if ($scope !== null && $connection->transactionLevel() < $scope->transactionLevel()) {
            $scope->close();
            unset($this->scopes[$connection]);
        }
    }

    public function owns(Connection $connection, NativeEntitlementScope $scope): bool
    {
        return ($this->scopes[$connection] ?? null) === $scope;
    }

    public function openInitializedResult(NativeFormInitializationFrame $proof): void
    {
        $parent = $this->current() ?? throw new EntitlementException(EntitlementFailure::IncompatiblePrefix);
        $derived = $parent->initializedResult($proof);
        $this->scopes[$proof->connection] = $derived;
        $installed = false;
        try {
            $proof->install($derived);
            $installed = true;
        } finally {
            if (! $installed) {
                $derived->close();
                $this->scopes[$proof->connection] = $parent;
            }
        }
    }

    public function closeInitializedResult(NativeFormInitializationFrame $proof): void
    {
        $derived = $proof->resultScope();
        if ($derived === null) {
            return;
        }
        $derived->close();
        if (($this->scopes[$proof->connection] ?? null) !== $derived) {
            return;
        }
        unset($this->scopes[$proof->connection]);
        if (DB::connection() === $proof->connection && $proof->connection->getPdo() === $proof->pdo
            && $proof->pdo->inTransaction()
            && $proof->connection->transactionLevel() >= $proof->parent->transactionLevel()) {
            $this->scopes[$proof->connection] = $proof->parent;
        }
    }

    private function prefix(array $ids): array
    {
        if (! array_is_list($ids) || count($ids) > $this->limits->get('max_user_roots')) {
            throw new EntitlementException(EntitlementFailure::LimitExceeded);
        }
        foreach ($ids as $id) {
            if (! EntitlementReadSet::identifier($id)) {
                throw new EntitlementException(EntitlementFailure::InvalidReadSet);
            }
        }
        $ids = array_values(array_unique($ids));
        sort($ids, SORT_NUMERIC);

        return $ids;
    }

    private function discover(EntitlementReadSet $readSet, array $prefix): EntitlementRootPlan
    {
        $workspaceIds = $readSet->workspaceIds;
        $maxWorkspaces = $this->limits->get('max_workspace_roots');
        if ($readSet->profile->includesAccountWorkspaces()) {
            if ($prefix === []) {
                throw new EntitlementException(EntitlementFailure::InvalidReadSet);
            }
            $additional = DB::table('user_workspace')->whereIn('user_id', $prefix)
                ->distinct()->orderBy('workspace_id')->limit($maxWorkspaces + 1)->pluck('workspace_id')->all();
            $workspaceIds = array_values(array_unique([...$workspaceIds, ...$additional]));
        }
        if ($readSet->profile->includesQuotaWorkspaces()) {
            $maxUsers = $this->limits->get('max_user_roots');
            $candidates = DB::table('user_workspace')->whereIn('workspace_id', $readSet->workspaceIds)
                ->where('role', User::ROLE_ADMIN)->distinct()->orderBy('user_id')
                ->limit($maxUsers + 1)->pluck('user_id')->all();
            if (count($candidates) > $maxUsers) {
                throw new EntitlementException(EntitlementFailure::LimitExceeded);
            }
            $additional = DB::table('user_workspace')->whereIn('user_id', $candidates)->where('role', User::ROLE_ADMIN)
                ->distinct()->orderBy('workspace_id')->limit($maxWorkspaces + 1)->pluck('workspace_id')->all();
            $workspaceIds = array_values(array_unique([...$workspaceIds, ...$additional]));
        }
        if (count($workspaceIds) > $maxWorkspaces) {
            throw new EntitlementException(EntitlementFailure::LimitExceeded);
        }
        sort($workspaceIds, SORT_NUMERIC);
        $workspaces = DB::table('workspaces')->whereIn('id', $workspaceIds)
            ->orderBy('id')->pluck('entitlement_revision', 'id')->all();
        if (array_keys($workspaces) !== $workspaceIds) {
            throw new EntitlementException(EntitlementFailure::PrefixChanged);
        }
        foreach ($workspaces as $revision) {
            if (! AuthorizationRevision::valid($revision)) {
                throw new EntitlementException(EntitlementFailure::Unavailable);
            }
        }
        $forms = Form::withTrashed()->whereKey(array_keys($readSet->formWorkspaces))
            ->orderBy('id')->pluck('workspace_id', 'id')->all();
        if ($forms !== $readSet->formWorkspaces) {
            throw new EntitlementException(EntitlementFailure::PrefixChanged);
        }
        $maxEdges = $this->limits->get('max_membership_edges');
        $rows = DB::table('user_workspace')->whereIn('workspace_id', $workspaceIds)->where('role', User::ROLE_ADMIN)
            ->orderBy('workspace_id')->orderBy('user_id')->orderBy('id')
            ->limit($maxEdges + 1)->get(['id', 'workspace_id', 'user_id', 'authorization_revision']);
        if ($rows->count() > $maxEdges) {
            throw new EntitlementException(EntitlementFailure::LimitExceeded);
        }
        $owners = array_fill_keys($workspaceIds, []);
        $dependent = $readSet->profile->includesAccountWorkspaces() ? $prefix : [];
        foreach ($rows as $row) {
            if (! EntitlementReadSet::identifier($row->user_id) || ! EntitlementReadSet::identifier($row->id)
                || ! AuthorizationRevision::valid($row->authorization_revision)
                || isset($owners[$row->workspace_id][$row->user_id])) {
                throw new EntitlementException(EntitlementFailure::Unavailable);
            }
            $owners[$row->workspace_id][$row->user_id] = [
                'user_id' => $row->user_id, 'membership_id' => $row->id,
                'authorization_revision' => $row->authorization_revision,
            ];
            $dependent[] = $row->user_id;
        }
        $dependent = array_values(array_unique($dependent));
        sort($dependent, SORT_NUMERIC);
        $users = array_values(array_unique([...$prefix, ...$dependent]));
        sort($users, SORT_NUMERIC);
        if (count($users) > $this->limits->get('max_user_roots')) {
            throw new EntitlementException(EntitlementFailure::LimitExceeded);
        }

        return new EntitlementRootPlan(
            $readSet,
            $workspaces,
            $users,
            $dependent,
            $owners,
            $readSet->profile->includesAccountWorkspaces() ? $prefix : [],
        );
    }
}
