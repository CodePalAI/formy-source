<?php

namespace App\Http\Controllers;

use App\Jobs\Billing\WorkspaceUsersUpdated;
use App\Models\Morning\MorningDocumentIssuance;
use App\Models\UserInvite;
use App\Service\Auth\EmailVerificationGate;
use App\Service\Morning\MorningTelemetry;
use App\Traits\EnsureUserHasWorkspace;
use Illuminate\Http\Request;
use App\Models\Workspace;
use App\Models\User;
use App\Service\Plans\PlanPolicy;
use App\Service\WorkspaceHelper;
use App\Service\WorkspaceMemberships;
use App\Service\Plans\NativeEntitlementChanges;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

class WorkspaceUserController extends Controller
{
    use EnsureUserHasWorkspace;

    public function __construct()
    {
        $this->middleware('auth');
    }

    public function listUsers(Request $request, Workspace $workspace)
    {
        $this->authorize('view', $workspace);

        return (new WorkspaceHelper($workspace))->getAllUsers();
    }

    public function addUser(Request $request, Workspace $workspace)
    {
        // Ahead of the policy, which refuses the same account with a plain 403,
        // so the editor can offer to resend the verification email.
        EmailVerificationGate::assertCanInviteMembers($request->user());
        $this->authorize('inviteUser', $workspace);

        $this->validate($request, [
            'email' => 'required|email',
            'role' => 'required|in:' . implode(',', User::ROLES),
        ]);

        // Users are persisted with a lowercased address and Postgres compares
        // case-sensitively, so every lookup and every row we write has to agree
        // on one casing. Normalizing at the entry point keeps the existing-user
        // lookup below, the invite row, and the lookup registration later runs
        // against that row (WorkspaceInviteService) all speaking the same
        // language — otherwise inviting "Bob@Example.com" both fails to match
        // the existing bob@example.com and mints an invite that only validates
        // if the invitee retypes their address with identical capitalization.
        $email = strtolower($request->email);

        $user = User::where('email', $email)->first();
        if (!$user || !$user->hasVerifiedEmail()) {
            // An unverified address is not proof of ownership, so a matching
            // user row is not sufficient to grant membership: anyone can point
            // their account at someone else's address. Fall through to the
            // invite flow, which mails a token to the address itself and only
            // grants access once that token comes back.
            return $this->inviteUser($workspace, $email, $request->role);
        }

        $added = app(WorkspaceMemberships::class)->locked($user, $workspace, function (User $member, Workspace $current) use ($request): bool {
            $this->authorize('inviteUser', $current);
            if ($current->users()->whereKey($member->id)->exists()) {
                return false;
            }
            PlanPolicy::assertCanInviteTeamMember($current);
            $current->users()->attach($member->id, ['role' => $request->role]);
            WorkspaceUsersUpdated::dispatch($current)->afterCommit();

            return true;
        });

        return $this->success([
            'message' => trans($added ? 'messages.workspace_user.added' : 'messages.workspace_user.already_in_workspace')
        ]);
    }

    private function inviteUser(Workspace $workspace, string $email, string $role)
    {
        return app(NativeEntitlementChanges::class)->run([], [$workspace->id], function () use ($workspace, $email, $role) {
            $current = Workspace::whereKey($workspace->id)->firstOrFail();
            $this->authorize('inviteUser', $current);

            return $this->inviteUserLocked($current, $email, $role);
        });
    }

    private function inviteUserLocked(Workspace $workspace, string $email, string $role)
    {
        PlanPolicy::assertCanInviteTeamMember($workspace);

        if (
            UserInvite::whereRaw('lower(email) = ?', [strtolower($email)])
            ->where('workspace_id', $workspace->id)
            ->notExpired()
            ->pending()
            ->exists()
        ) {
            return $this->success([
                'message' => trans('messages.workspace_user.already_invited')
            ]);
        }

        // Send new invite
        $invite = UserInvite::inviteUser($email, $role, $workspace, now()->addDays(7));

        return $this->success([
            'message' => trans('messages.workspace_user.invitation_sent'),
            'invite' => $invite
        ]);
    }

    public function updateUserRole(Request $request, Workspace $workspace, User $user)
    {
        $this->authorize('adminAction', $workspace);
        $this->validate($request, [
            'role' => 'required|in:' . implode(',', User::ROLES),
        ]);

        app(WorkspaceMemberships::class)->locked($user, $workspace, function (User $member, Workspace $current) use ($request): void {
            $this->authorize('adminAction', $current);
            if ($request->role !== User::ROLE_ADMIN && $current->isLastAdmin($member)) {
                abort(403, trans('messages.workspace_user.last_admin_required'));
            }
            app(WorkspaceMemberships::class)->changeRoleLocked($member, $current, $request->role);
        });

        return $this->success([
            'message' => trans('messages.workspace_user.role_changed')
        ]);
    }

    public function removeUser(Request $request, Workspace $workspace, User $user)
    {
        $this->authorize('adminAction', $workspace);
        if (!$workspace->users()->whereKey($user->id)->exists()) {
            abort(404);
        }

        $this->detachMember($workspace, $user, 'adminAction');
        WorkspaceUsersUpdated::dispatch($workspace)->afterCommit();

        return $this->success([
            'message' => trans('messages.workspace_user.removed')
        ]);
    }

    public function leaveWorkspace(Request $request, Workspace $workspace)
    {
        $this->authorize('view', $workspace);

        $user = $request->user();
        $this->detachMember($workspace, $user, 'view');

        return $this->success([
            'message' => trans('messages.workspace_user.left')
        ]);
    }

    /**
     * Detach a member behind a lock on the workspace row.
     *
     * Both guards below read membership and then act on it, so without
     * serialisation two members leaving in the same instant each see the
     * other still present, both take the "someone remains" branch, and the
     * workspace lands empty with Morning live — the exact state these checks
     * exist to prevent.
     */
    private function detachMember(Workspace $workspace, User $user, string $ability): void
    {
        app(WorkspaceMemberships::class)->locked($user, $workspace, function (User $member, Workspace $lockedWorkspace) use ($ability): void {
            $this->authorize($ability, $lockedWorkspace);
            if (!$lockedWorkspace->users()->whereKey($member->id)->exists()) {
                abort(404);
            }
            $this->assertNotStrandingWorkspace($lockedWorkspace, $member);
            $lockedWorkspace->users()->detach($member->id);
            $this->ensureUserHasWorkspace($member);
            $this->recordAbandonedLedger($lockedWorkspace);
        });
    }

    /**
     * Refuse a detach that would leave the workspace unattended.
     *
     * Two different hazards share this check. With members left behind,
     * removing the last admin makes the workspace undeletable and, because
     * every Morning guard wants the same role, unmanageable. With nobody left
     * behind, no person is locked out — but the forms stay public and nothing
     * on the submission path consults membership, so an active Morning
     * integration would go on writing irreversible tax documents on the
     * workspace's credentials with no admin to receive the alerts, switch it
     * off, or delete the workspace. Only the global kill switch would stop it,
     * and that stops every other customer too.
     *
     * Deliberately not gated on the kill switch. This check reads
     * `form_integrations` and `forms`, neither of which is new, so there is no
     * migration to wait for — and the switch is the documented incident lever,
     * expected to be flipped off temporarily. Skipping the refusal while it is
     * off would let a workspace with a live integration be emptied during the
     * very window the operator was buying to investigate, and issuance would
     * resume unattended the moment the switch went back on.
     */
    private function assertNotStrandingWorkspace(Workspace $workspace, User $user): void
    {
        if ($workspace->users()->count() > 1) {
            if ($workspace->isLastAdmin($user)) {
                abort(403, trans('messages.workspace_user.last_admin_required'));
            }

            return;
        }

        if ($workspace->activeMorningIntegrations()->exists()) {
            abort(403, trans('messages.workspace_user.last_member_issuer_active'));
        }
    }

    /**
     * An emptied workspace keeps its Morning records, but every read path
     * starts from a member, so they are now unreachable through the product.
     * Nothing is destroyed, so this is a warning rather than an alert — but it
     * happens on one click, and a stranded connection holds live credentials
     * for the customer's real Morning account that nobody can now rotate,
     * revoke or delete.
     */
    private function recordAbandonedLedger(Workspace $workspace): void
    {
        if ($workspace->users()->count() > 0) {
            return;
        }

        // These two tables ship with this feature, so a node can be running
        // the new code before the migration lands and removing a member must
        // not 500 on that. Gated on the tables actually being absent rather
        // than on the kill switch: rows written while it was on outlive it
        // being flipped off, and those are exactly the ones worth reporting.
        if (!Schema::hasTable('morning_document_issuances') || !Schema::hasTable('morning_connections')) {
            return;
        }

        $issuances = MorningDocumentIssuance::query()
            ->where('workspace_id', $workspace->id)
            ->count();
        $connections = $workspace->morningConnections()->count();

        if ($issuances === 0 && $connections === 0) {
            return;
        }

        app(MorningTelemetry::class)->record(MorningTelemetry::LEDGER_ABANDONED, [
            'workspace_id' => $workspace->id,
            'issuances_stranded' => $issuances,
            'connections_stranded' => $connections,
        ]);
    }
}
