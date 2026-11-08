<?php

namespace App\Service\Review;

use App\Models\Review\ReviewWorkspaceAccess;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Studio\Power\StudioPower;
use Illuminate\Support\Collection;

/**
 * Who may open "עין שנייה".
 *
 * A member of a workspace listed in `review_workspace_access`, which
 * `php artisan review:access` and the admin panel's lookup (the "עין שנייה"
 * switch, per account) keep. Formy staff (moderators) may in any
 * workspace they belong to, so the team can prepare a demo before opening it
 * for a customer. The client asks the same question through
 * `GET /review/{workspace}/access`, so the menu entry and the API cannot
 * disagree.
 *
 * While Document Studio's power switch is `off`, a customer may still read,
 * delete and decide, but not start a check: {@see pausedFor()}.
 *
 * Deliberately not an account feature flag or a plan feature: both are inputs
 * to the native entitlement seal (NativeEntitlementManifest), and opening a
 * pilot for one customer must not need a re-seal.
 */
class ReviewAccess
{
    public function workspaceEnabled(Workspace|int $workspace): bool
    {
        $id = $workspace instanceof Workspace ? $workspace->id : $workspace;

        return ReviewWorkspaceAccess::query()->whereKey($id)->exists();
    }

    public function isStaff(User $user): bool
    {
        return (bool) $user->moderator;
    }

    public function userCanUse(User $user, Workspace $workspace): bool
    {
        return $user->ownsWorkspace($workspace)
            && ($this->workspaceEnabled($workspace) || $this->isStaff($user));
    }

    public function userCanWrite(User $user, Workspace $workspace): bool
    {
        return $this->userCanUse($user, $workspace) && ! $workspace->isReadonlyUser($user);
    }

    /**
     * Studio's power switch is `off`: no new checks for customers (a drop, a
     * recheck, a retry), because each one needs the docs engine the switch
     * keeps asleep. Staff keep them, as they keep Studio.
     */
    public function pausedFor(User $user): bool
    {
        return ! $this->isStaff($user) && app(StudioPower::class)->pausesCustomers();
    }

    public function enable(Workspace $workspace, ?User $by = null, ?string $note = null): ReviewWorkspaceAccess
    {
        return ReviewWorkspaceAccess::query()->updateOrCreate(
            ['workspace_id' => $workspace->id],
            [
                'enabled_by' => $by?->id,
                'enabled_at' => now(),
                'note' => $note !== null && trim($note) !== '' ? mb_substr(trim($note), 0, 255) : null,
            ],
        );
    }

    public function disable(Workspace $workspace): bool
    {
        return ReviewWorkspaceAccess::query()->whereKey($workspace->id)->delete() > 0;
    }

    /**
     * The workspaces an account administers: what the admin panel's switch
     * and `review:access --user` open or close together.
     *
     * @return Collection<int, Workspace>
     */
    public function administeredWorkspaces(User $user): Collection
    {
        return $user->workspaces()->wherePivot('role', User::ROLE_ADMIN)->orderBy('workspaces.id')->get();
    }

    /**
     * The account as the admin panel shows it: on when every workspace it
     * administers is open, partly on when only some are.
     *
     * @return array{enabled: bool, partial: bool, staff: bool, workspaces: list<array<string, mixed>>}
     */
    public function stateForUser(User $user): array
    {
        $workspaces = $this->administeredWorkspaces($user);
        $rows = ReviewWorkspaceAccess::query()
            ->with('enabledBy:id,name')
            ->whereIn('workspace_id', $workspaces->modelKeys())
            ->get()
            ->keyBy('workspace_id');

        $items = $workspaces->map(function (Workspace $workspace) use ($rows) {
            $row = $rows->get($workspace->id);

            return [
                'id' => $workspace->id,
                'name' => $workspace->name,
                'enabled' => $row !== null,
                'enabled_at' => $row?->enabled_at?->toIso8601String(),
                'enabled_by' => $row?->enabledBy === null ? null : ['id' => $row->enabledBy->id, 'name' => $row->enabledBy->name],
                'note' => $row?->note,
            ];
        })->values()->all();

        $open = count(array_filter($items, static fn (array $item) => $item['enabled']));

        return [
            'enabled' => $items !== [] && $open === count($items),
            'partial' => $open > 0 && $open < count($items),
            'staff' => $this->isStaff($user),
            'workspaces' => $items,
        ];
    }

    /** @return list<int> the workspaces that were opened */
    public function enableForUser(User $user, ?User $by = null, ?string $note = null): array
    {
        return $this->administeredWorkspaces($user)
            ->each(fn (Workspace $workspace) => $this->enable($workspace, $by, $note))
            ->modelKeys();
    }

    /** @return list<int> the workspaces that were closed */
    public function disableForUser(User $user): array
    {
        return $this->administeredWorkspaces($user)
            ->filter(fn (Workspace $workspace) => $this->disable($workspace))
            ->modelKeys();
    }
}
