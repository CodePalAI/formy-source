<?php

namespace App\Service\Admin;

use App\Models\Partners\PartnerConnection;
use Illuminate\Database\Eloquent\Collection as EloquentCollection;
use Illuminate\Support\Collection;

class PartnerConnectionPresenter
{
    public const PARTNER_FILTERS = ['all', 'any', 'fireberry', 'cashcow', 'morning', 'none'];

    /**
     * @param  EloquentCollection<int, \App\Models\User>  $users
     */
    public static function attachToUsers(EloquentCollection $users): void
    {
        $userIds = $users->pluck('id')->filter()->values();
        $workspaceIds = $users->flatMap(fn ($user) => $user->relationLoaded('workspaces')
            ? $user->workspaces->pluck('id')
            : collect())->filter()->unique()->values();

        if ($userIds->isEmpty() && $workspaceIds->isEmpty()) {
            return;
        }

        $connections = PartnerConnection::query()
            ->select('id', 'partner', 'status', 'workspace_id', 'owner_user_id')
            ->where(function ($query) use ($userIds, $workspaceIds): void {
                if ($userIds->isNotEmpty()) {
                    $query->whereIn('owner_user_id', $userIds);
                }
                if ($workspaceIds->isNotEmpty()) {
                    $method = $userIds->isNotEmpty() ? 'orWhereIn' : 'whereIn';
                    $query->{$method}('workspace_id', $workspaceIds);
                }
            })
            ->orderBy('partner')
            ->get();

        $byOwner = $connections->whereNotNull('owner_user_id')->groupBy('owner_user_id');
        $byWorkspace = $connections->whereNotNull('workspace_id')->groupBy('workspace_id');

        $users->each(function ($user) use ($byOwner, $byWorkspace): void {
            $items = collect($byOwner->get($user->id, []));
            if ($user->relationLoaded('workspaces')) {
                foreach ($user->workspaces as $workspace) {
                    $items = $items->merge($byWorkspace->get($workspace->id, []));
                }
            }
            $user->setAttribute('backoffice_partner_connections', self::compact($items));
        });
    }

    /**
     * @param  EloquentCollection<int, \App\Models\Workspace>  $workspaces
     */
    public static function attachToWorkspaces(EloquentCollection $workspaces): void
    {
        $ids = $workspaces->pluck('id')->filter()->values();
        if ($ids->isEmpty()) {
            return;
        }

        $connections = PartnerConnection::query()
            ->select('id', 'partner', 'status', 'workspace_id')
            ->whereIn('workspace_id', $ids)
            ->orderBy('partner')
            ->get()
            ->groupBy('workspace_id');

        $workspaces->each(fn ($workspace) => $workspace->setAttribute(
            'backoffice_partner_connections',
            self::compact(collect($connections->get($workspace->id, []))),
        ));
    }

    /**
     * @param  EloquentCollection<int, \App\Models\Billing\Subscription>  $subscriptions
     */
    public static function attachToSubscriptions(EloquentCollection $subscriptions): void
    {
        $users = new EloquentCollection($subscriptions
            ->map(fn ($subscription) => $subscription->billable)
            ->filter(fn ($billable) => $billable instanceof \App\Models\User)
            ->unique('id')
            ->values()
            ->all());

        self::attachToUsers($users);
    }

    /**
     * @param  Collection<int, PartnerConnection>  $connections
     * @return list<array{partner: string, status: string}>
     */
    public static function compact(Collection $connections): array
    {
        return $connections
            ->unique(fn (PartnerConnection $connection) => $connection->partner . ':' . $connection->status)
            ->map(fn (PartnerConnection $connection) => [
                'partner' => $connection->partner,
                'status' => $connection->status,
            ])
            ->values()
            ->all();
    }

    public static function constrainUser($query, string $partner): void
    {
        if ($partner === '' || $partner === 'all') {
            return;
        }

        if ($partner === 'any') {
            $query->where(function ($scope): void {
                $scope->whereExists(self::ownerExistsSql())
                    ->orWhereExists(self::workspaceExistsSql());
            });
            return;
        }

        if ($partner === 'none') {
            $query->whereNotExists(self::ownerExistsSql())
                ->whereNotExists(self::workspaceExistsSql());
            return;
        }

        $query->where(function ($scope) use ($partner): void {
            $scope->whereExists(self::ownerExistsSql($partner))
                ->orWhereExists(self::workspaceExistsSql($partner));
        });
    }

    public static function constrainWorkspace($query, string $partner): void
    {
        if ($partner === '' || $partner === 'all') {
            return;
        }

        if ($partner === 'any') {
            $query->whereExists(self::workspaceDirectExistsSql());
            return;
        }

        if ($partner === 'none') {
            $query->whereNotExists(self::workspaceDirectExistsSql());
            return;
        }

        $query->whereExists(self::workspaceDirectExistsSql($partner));
    }

    private static function ownerExistsSql(?string $partner = null): \Closure
    {
        return function ($exists) use ($partner): void {
            $exists->selectRaw('1')
                ->from('partner_connections')
                ->whereColumn('partner_connections.owner_user_id', 'users.id');
            if ($partner !== null) {
                $exists->where('partner_connections.partner', $partner);
            }
        };
    }

    private static function workspaceExistsSql(?string $partner = null): \Closure
    {
        return function ($exists) use ($partner): void {
            $exists->selectRaw('1')
                ->from('partner_connections')
                ->join('user_workspace', 'user_workspace.workspace_id', '=', 'partner_connections.workspace_id')
                ->whereColumn('user_workspace.user_id', 'users.id');
            if ($partner !== null) {
                $exists->where('partner_connections.partner', $partner);
            }
        };
    }

    private static function workspaceDirectExistsSql(?string $partner = null): \Closure
    {
        return function ($exists) use ($partner): void {
            $exists->selectRaw('1')
                ->from('partner_connections')
                ->whereColumn('partner_connections.workspace_id', 'workspaces.id');
            if ($partner !== null) {
                $exists->where('partner_connections.partner', $partner);
            }
        };
    }
}
