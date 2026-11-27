<?php

namespace App\Service;

use App\Models\User;
use App\Models\UserWorkspace;
use App\Models\Workspace;
use App\Service\Auth\AuthorizationRevision;
use App\Service\Auth\UserAuthorizationLock;
use App\Service\Plans\NativeEntitlementChanges;
use Closure;
use Illuminate\Support\Facades\DB;
use LogicException;

final readonly class WorkspaceMemberships
{
    public function __construct(private UserAuthorizationLock $actors)
    {
    }

    /** Serialization only: the caller must apply its native Gate and business rules after these locks. */
    public function locked(User $member, Workspace $workspace, Closure $action): mixed
    {
        return app(NativeEntitlementChanges::class)->run([$member->id], [$workspace->id], function () use ($member, $workspace, $action): mixed {
            $member = $this->actors->acquire($member->id);
            $workspace = Workspace::whereKey($workspace->id)->lockForUpdate()->firstOrFail();

            return $action($member, $workspace);
        });
    }

    public function changeRoleLocked(User $member, Workspace $workspace, string $role): void
    {
        if (DB::transactionLevel() < 1 || ! in_array($role, User::ROLES, true)) {
            throw new LogicException('Role changes require native membership locks and a valid role.');
        }
        $membership = UserWorkspace::where('user_id', $member->id)->where('workspace_id', $workspace->id)
            ->lockForUpdate()->firstOrFail();
        if (! AuthorizationRevision::valid($membership->authorization_revision)) {
            throw new LogicException('Invalid membership authorization revision.');
        }
        if ($membership->role !== $role) {
            $membership->forceFill([
                'role' => $role,
                'authorization_revision' => AuthorizationRevision::next($membership->authorization_revision),
            ])->save();
        }
    }
}
