<?php

namespace App\Service\Employees;

use App\Models\Employees\EmployeeMemberRole;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Plans\EntitlementException;

/**
 * Who may open employee onboarding (קליטת עובדים), and what they may do.
 *
 * Open to a member of a workspace that has the `employee_onboarding` plan
 * feature: false on every tier, so granted per account by the flag of the
 * same name and inherited by every workspace that account administers. There
 * is deliberately no staff bypass; `employees:grant-flag --user=` gives a
 * Formy admin account the flag.
 *
 * Inside, a product role decides the rest. Without an explicit role a
 * workspace admin is a manager, an editor a coordinator and a read-only
 * member a viewer. A read-only member is never more than a viewer.
 */
class EmployeesAccess
{
    public const FEATURE = 'employee_onboarding';

    /** What each role may do. `files` covers previews, extracted values and downloads. */
    public const ABILITIES = [
        EmployeeMemberRole::MANAGER => ['view', 'files', 'create', 'send', 'review', 'settings', 'roles', 'delete'],
        EmployeeMemberRole::COORDINATOR => ['view', 'files', 'create', 'send'],
        EmployeeMemberRole::REVIEWER => ['view', 'files', 'review'],
        EmployeeMemberRole::VIEWER => ['view'],
    ];

    public const ALL_ABILITIES = ['view', 'files', 'create', 'send', 'review', 'settings', 'roles', 'delete'];

    public function workspaceEnabled(Workspace $workspace): bool
    {
        try {
            return $workspace->hasFeature(self::FEATURE);
        } catch (EntitlementException $exception) {
            $exception->logFailedClosed('employees_access', self::FEATURE, $workspace->id);

            return false;
        }
    }

    public function userCanUse(User $user, Workspace $workspace): bool
    {
        return $user->ownsWorkspace($workspace) && $this->workspaceEnabled($workspace);
    }

    public function roleFor(User $user, Workspace $workspace): string
    {
        $readonly = $workspace->isReadonlyUser($user);
        if ($readonly) {
            return EmployeeMemberRole::VIEWER;
        }

        $explicit = EmployeeMemberRole::query()
            ->where('workspace_id', $workspace->id)
            ->where('user_id', $user->id)
            ->value('role');

        if (is_string($explicit) && in_array($explicit, EmployeeMemberRole::ROLES, true)) {
            return $explicit;
        }

        return $workspace->isAdminUser($user) ? EmployeeMemberRole::MANAGER : EmployeeMemberRole::COORDINATOR;
    }

    /** @return array<string, bool> */
    public function abilities(User $user, Workspace $workspace): array
    {
        $granted = self::ABILITIES[$this->roleFor($user, $workspace)] ?? [];

        return array_combine(self::ALL_ABILITIES, array_map(fn (string $a) => in_array($a, $granted, true), self::ALL_ABILITIES));
    }

    public function can(User $user, Workspace $workspace, string $ability): bool
    {
        return in_array($ability, self::ABILITIES[$this->roleFor($user, $workspace)] ?? [], true);
    }
}
