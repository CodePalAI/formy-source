<?php

namespace App\Policies;

use App\Exceptions\PlanLimitException;
use App\Models\User;
use App\Models\Workspace;
use App\Models\UserWorkspace;
use App\Service\Plans\PlanPolicy;
use App\Service\UserHelper;
use Illuminate\Auth\Access\HandlesAuthorization;
use App\Service\Auth\EmailVerificationGate;
use Illuminate\Auth\Access\Response;

class WorkspacePolicy
{
    use HandlesAuthorization;

    /**
     * Determine whether the user can view any models.
     *
     * @return mixed
     */
    public function viewAny(User $user)
    {
        // Check if authenticated via Sanctum token
        if ($token = $user->currentAccessToken()) {
            return $token->can('workspaces-read');
        }

        return true;
    }

    /**
     * Determine whether the user can view the model.
     *
     * @return mixed
     */
    public function view(User $user, Workspace $workspace)
    {
        if ($token = $user->currentAccessToken()) {
            if (! $token->can('workspaces-read')) {
                return false;
            }

            return $this->requireOwnedWorkspace($user, $workspace);
        }

        return $user->ownsWorkspace($workspace);
    }

    /**
     * Determine whether the user can create models.
     *
     * @return mixed
     */
    public function create(User $user)
    {
        if (($token = $user->currentAccessToken()) && ! $token->can('workspaces-write')) {
            return false;
        }

        // The plan's workspace cap, read the way the controller asserts it, so
        // an enterprise contract's exemptions hold here too: its customer
        // admins create workspaces for the organisation, and its linked
        // workspaces never use up a member's own allowance.
        try {
            PlanPolicy::assertCanCreateWorkspace($user);
        } catch (PlanLimitException) {
            return Response::deny(trans('messages.workspace.free_limit_reached'));
        }

        return true;
    }

    /**
     * Determine whether the user can update the model.
     *
     * @return mixed
     */
    public function update(User $user, Workspace $workspace)
    {
        // Renaming is a write. A `readonly` member is barred from every other
        // mutation in the workspace (see `FormPolicy::canAccessWritableForm`
        // and `delete()` below), so letting them relabel the workspace itself
        // -- which is what every member sees in the switcher -- was an
        // inconsistency, not an intentional carve-out.
        if ($workspace->isReadonlyUser($user)) {
            return false;
        }

        if ($token = $user->currentAccessToken()) {
            if (! $token->can('workspaces-write')) {
                return false;
            }

            return $this->requireOwnedWorkspace($user, $workspace);
        }

        // The readonly bar above is not a membership check: `isReadonlyUser()`
        // is false for someone with no membership at all.
        return $user->ownsWorkspace($workspace);
    }

    /**
     * Determine whether the user can delete the model.
     *
     * @return mixed
     */
    public function delete(User $user, Workspace $workspace)
    {
        if (!$user->ownsWorkspace($workspace)) {
            return Response::deny(trans('messages.workspace.delete_forbidden'));
        }

        // Membership alone used to be the whole test. Deleting a workspace is
        // a hard delete — `Workspace` has no SoftDeletes — and it cascades to
        // every form, submission and Morning issuance row, so a `readonly`
        // member invited to a second workspace could permanently destroy
        // someone else's data, including the ledger proving irreversible tax
        // documents were issued.
        if (!$workspace->isAdminUser($user)) {
            return Response::deny(trans('messages.workspace.delete_forbidden'));
        }

        if ($user->workspaces()->count() <= 1) {
            return Response::deny(trans('messages.workspace.delete_last_forbidden'));
        }

        if ($token = $user->currentAccessToken()) {
            return $token->can('workspaces-write');
        }

        return true;
    }

    /**
     * Determine whether the user can restore the model.
     *
     * @return mixed
     */
    public function restore(User $user, Workspace $workspace)
    {
        return false;
    }

    /**
     * Determine whether the user can permanently delete the model.
     *
     * @return mixed
     */
    public function forceDelete(User $user, Workspace $workspace)
    {
        return false;
    }

    public function inviteUser(User $user, Workspace $workspace)
    {
        if (!$this->adminAction($user, $workspace)) {
            return Response::deny(trans('messages.policy.workspace_admin_required'));
        }

        // FORMY-SEC-1b, the backstop for EmailVerificationGate::assertCanInviteMembers.
        if (! EmailVerificationGate::canInviteMembers($user)) {
            return Response::deny(trans('messages.email_verification.invite_members'));
        }

        // In case of special license, check license limit
        $billingOwner = $workspace->billingOwners()->first();
        if ($billingOwner && ($license = $billingOwner->activeLicense())) {
            $userActiveMembers = (new UserHelper($billingOwner))->getActiveMembersCount();
            if ($userActiveMembers >= $license->max_users_limit_count) {
                return Response::deny(trans('messages.policy.license_user_limit_reached'));
            }
        }

        // If using Sanctum token, require write ability first
        if ($token = $user->currentAccessToken()) {
            if (! $token->can('workspaces-write')) {
                return Response::deny(trans('messages.policy.workspaces_write_required'));
            }
        }

        return true;
    }

    /**
     * Determine whether the user is an admin in the workspace.
     *
     * @return mixed
     */
    public function adminAction(User $user, Workspace $workspace)
    {
        // Sanctum token must include write ability
        if ($token = $user->currentAccessToken()) {
            if (! $token->can('workspaces-write')) {
                return false;
            }
        }

        $userWorkspace = UserWorkspace::where('user_id', $user->id)
            ->where('workspace_id', $workspace->id)
            ->first();

        // Sanctum-only: split what a single boolean used to conflate. Not a
        // member at all is a cross-tenant mismatch => 404 (concealment). A
        // resolved membership with a non-admin role is a real, same-tenant
        // permission shortfall => plain 403. JWT/session keep the original
        // single boolean, unchanged.
        if ($user->currentAccessToken() && !$userWorkspace) {
            abort(404);
        }

        return $userWorkspace && $userWorkspace->role === 'admin';
    }

    public function ownsWorkspace(User $user, Workspace $workspace)
    {
        // Every current caller of this policy already gates on a sibling
        // ability check first — either a paired `authorize()` call in the
        // same controller action (e.g. `viewAny`/`create` on `Form::class`)
        // or, for Zapier's direct routes, the route's own `ability:` /
        // `CheckForAnyAbility` middleware. So for a Sanctum token reaching
        // here, "not the workspace owner" is unambiguously a cross-tenant
        // mismatch, not a missing scope — conceal it as 404 rather than 403.
        // JWT/session callers keep the plain boolean unchanged.
        if ($user->currentAccessToken()) {
            return $this->requireOwnedWorkspace($user, $workspace);
        }

        return $user->ownsWorkspace($workspace);
    }

    /**
     * Sanctum-only: the caller has already confirmed the token carries the
     * required ability. Conceal a cross-tenant workspace as 404 rather than
     * returning a plain `false` (which every call site here converts to a
     * generic 403), matching the 401/403/404 contract: 401 unauthenticated,
     * 403 valid token/session lacking scope or policy, 404 cross-tenant.
     */
    private function requireOwnedWorkspace(User $user, Workspace $workspace): bool
    {
        if (! $user->ownsWorkspace($workspace)) {
            abort(404);
        }

        return true;
    }
}
