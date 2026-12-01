<?php

namespace App\Service\Studio;

use App\Models\Enterprise\EnterpriseContract;
use App\Models\Studio\StudioWorkspaceAccess;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Enterprise\EnterpriseContracts;
use App\Service\Plans\EntitlementException;
use App\Service\Studio\Power\StudioPower;

/**
 * Who may open the Document Studio.
 *
 * A member of a workspace may, when the workspace has the `document_studio`
 * plan feature: false on every tier, so granted per account by the
 * `document_studio` flag from the admin panel, and inherited by every
 * workspace that account administers. During the move to the flag, a
 * workspace listed in `studio_workspace_access` opens it too. Formy staff (a
 * global admin or moderator) may in any workspace they belong to, so the
 * team can prepare a workspace before granting it.
 */
class StudioAccess
{
    /** The plan feature, and the account flag that grants it. */
    public const FEATURE = 'document_studio';

    /**
     * Whether the workspace has the studio as a plan feature, which the
     * account flag grants. Should entitlements be unavailable (a stale seal),
     * the answer is no: the allowlist and staff still open the studio.
     */
    public function workspaceFlagged(Workspace $workspace): bool
    {
        try {
            return $workspace->hasFeature(self::FEATURE);
        } catch (EntitlementException) {
            return false;
        }
    }

    /** Listed in `studio_workspace_access`: the pilot's allowlist, while the flag takes over. */
    public function workspaceEnabled(Workspace|int $workspace): bool
    {
        $id = $workspace instanceof Workspace ? $workspace->id : $workspace;

        return StudioWorkspaceAccess::query()->whereKey($id)->exists();
    }

    public function isStaff(User $user): bool
    {
        return (bool) $user->moderator;
    }

    public function userCanUse(User $user, Workspace $workspace): bool
    {
        return $user->ownsWorkspace($workspace)
            && ($this->workspaceEnabled($workspace) || $this->isStaff($user) || $this->workspaceFlagged($workspace) || $this->contractGrants($workspace));
    }

    /**
     * An enterprise contract with Document Studio covers the workspace: in
     * its term and grace, and read-only for the export window after them, so
     * the whole library can still be taken away.
     */
    public function contractGrants(Workspace $workspace): bool
    {
        $contract = app(EnterpriseContracts::class)->contractForWorkspace($workspace);

        return $contract !== null
            && $contract->hasFeature(self::FEATURE)
            && in_array($contract->phase(), [EnterpriseContract::PHASE_ACTIVE, EnterpriseContract::PHASE_GRACE, EnterpriseContract::PHASE_EXPORT_ONLY], true);
    }

    /**
     * After the contract's term and grace, Studio is read-only for whoever
     * has it from the contract alone: the library can be browsed, downloaded
     * and exported, nothing more. Staff, the pilot allowlist and an account
     * of its own with the flag keep what they had.
     */
    public function readOnlyAfterTerm(User $user, Workspace $workspace): bool
    {
        if (! app(EnterpriseContracts::class)->exportOnly($workspace) || ! $this->contractGrants($workspace)) {
            return false;
        }

        return ! ($this->workspaceEnabled($workspace) || $this->isStaff($user) || $this->workspaceFlagged($workspace));
    }

    /**
     * Studio's power switch is `off`: closed to customers until it is turned
     * back on. Staff keep it, to check the library while it is off.
     */
    public function pausedFor(User $user): bool
    {
        return ! $this->isStaff($user) && app(StudioPower::class)->pausesCustomers();
    }

    public function enable(Workspace $workspace, ?User $by = null, ?string $note = null): StudioWorkspaceAccess
    {
        return StudioWorkspaceAccess::query()->updateOrCreate(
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
        return StudioWorkspaceAccess::query()->whereKey($workspace->id)->delete() > 0;
    }
}
