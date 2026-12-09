<?php

namespace App\Service\Employees;

use App\Models\Employees\EmployeeMemberRole;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Members' product roles (contract §2.13). Without an explicit role a
 * workspace admin is a manager, an editor a coordinator and a read-only
 * member a viewer, and a read-only member can never be more than a viewer.
 * There is always at least one manager.
 */
class EmployeeMembers
{
    public function __construct(private EmployeeAudit $audit)
    {
    }

    /** @return list<array{user_id: int, name: string, email: string, workspace_role: string, role: string, role_source: string}> */
    public function list(Workspace $workspace): array
    {
        $explicit = EmployeeMemberRole::query()->where('workspace_id', $workspace->id)->pluck('role', 'user_id');

        return $workspace->users()->orderBy('name')->orderBy('users.id')->get(['users.id', 'users.name', 'users.email'])
            ->map(fn (User $user) => $this->member($user, (string) $user->pivot->role, $explicit->get($user->id)))
            ->values()->all();
    }

    /** Sets (or with null resets) a member's role. */
    public function update(Workspace $workspace, User $actor, int $userId, ?string $role): array
    {
        $member = $workspace->users()->where('users.id', $userId)->first(['users.id', 'users.name', 'users.email']);
        abort_if($member === null, 404, trans('employees.not_found'));
        $workspaceRole = (string) $member->pivot->role;

        if ($role !== null && $role !== EmployeeMemberRole::VIEWER && $workspaceRole === User::ROLE_READONLY) {
            throw ValidationException::withMessages(['role' => trans('employees.validation.readonly_viewer')]);
        }

        return DB::transaction(function () use ($workspace, $actor, $member, $workspaceRole, $role) {
            $explicit = EmployeeMemberRole::query()->where('workspace_id', $workspace->id)->lockForUpdate()->pluck('role', 'user_id');
            $from = self::effective($workspaceRole, $explicit->get($member->id));
            $to = self::effective($workspaceRole, $role);

            if ($from === EmployeeMemberRole::MANAGER && $to !== EmployeeMemberRole::MANAGER && $this->managerCount($workspace, $explicit) <= 1) {
                throw ValidationException::withMessages(['role' => trans('employees.validation.last_manager')]);
            }

            if ($role === null) {
                EmployeeMemberRole::query()->where('workspace_id', $workspace->id)->where('user_id', $member->id)->delete();
            } else {
                EmployeeMemberRole::query()->updateOrCreate(
                    ['workspace_id' => $workspace->id, 'user_id' => $member->id],
                    ['role' => $role],
                );
            }

            if ($explicit->get($member->id) !== $role) {
                $this->audit->record((int) $workspace->id, null, 'member.role_changed', [
                    'user_id' => $member->id,
                    'from' => $from,
                    'to' => $to,
                ], $actor, subjectType: 'member', subjectId: $member->id);
            }

            return $this->member($member, $workspaceRole, $role);
        });
    }

    private function member(User $user, string $workspaceRole, ?string $explicit): array
    {
        $valid = is_string($explicit) && in_array($explicit, EmployeeMemberRole::ROLES, true);

        return [
            'user_id' => $user->id,
            'name' => $user->name,
            'email' => $user->email,
            'workspace_role' => $workspaceRole,
            'role' => self::effective($workspaceRole, $explicit),
            'role_source' => $valid && $workspaceRole !== User::ROLE_READONLY ? 'explicit' : 'default',
        ];
    }

    /** The same resolution as EmployeesAccess::roleFor, from data already loaded. */
    private static function effective(string $workspaceRole, ?string $explicit): string
    {
        if ($workspaceRole === User::ROLE_READONLY) {
            return EmployeeMemberRole::VIEWER;
        }
        if (is_string($explicit) && in_array($explicit, EmployeeMemberRole::ROLES, true)) {
            return $explicit;
        }

        return $workspaceRole === User::ROLE_ADMIN ? EmployeeMemberRole::MANAGER : EmployeeMemberRole::COORDINATOR;
    }

    private function managerCount(Workspace $workspace, Collection $explicit): int
    {
        return DB::table('user_workspace')->where('workspace_id', $workspace->id)->get(['user_id', 'role'])
            ->filter(fn ($row) => self::effective((string) $row->role, $explicit->get($row->user_id)) === EmployeeMemberRole::MANAGER)
            ->count();
    }
}
