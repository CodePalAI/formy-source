<?php

declare(strict_types=1);

namespace App\Services\AnnualReport;

use App\Models\User;
use App\Models\Workspace;
use App\Services\Pdf\FormDocumentTemplate;

/**
 * Who may send annual reports for remote signing.
 *
 * Dark launch, shaped like Morning's partner switch (MorningPartnerAccess):
 *
 * - `annual_report.enabled` is the kill switch for the whole mode.
 * - While `annual_report.customers_enabled` is off (the default), only Formy
 *   staff (a global admin or moderator) and the user ids listed in
 *   `annual_report.user_ids` can send.
 * - Everyone else sees nothing: the menu entry is hidden and every
 *   representative endpoint answers 404.
 *
 * Deliberately not an account feature flag or a plan feature: both are part of
 * the native entitlement seal (NativeEntitlementManifest), and this switch has
 * to move without a re-seal.
 *
 * The signer side is not gated per person (the client has no account): a link
 * exists only because an allowed representative sent it, and the kill switch
 * still stops it.
 */
final class AnnualReportAccess
{
    public function modeEnabled(): bool
    {
        return (bool) config('annual_report.enabled', true);
    }

    public function customersEnabled(): bool
    {
        return (bool) config('annual_report.customers_enabled', false);
    }

    public function isStaff(?User $user): bool
    {
        if ($user === null) {
            return false;
        }

        if ($user->admin || $user->moderator) {
            return true;
        }

        return in_array((int) $user->id, array_map('intval', (array) config('annual_report.user_ids', [])), true);
    }

    /** May this person send annual reports at all (in any workspace)? */
    public function enabledFor(?User $user): bool
    {
        return $user !== null
            && $this->modeEnabled()
            && ($this->customersEnabled() || $this->isStaff($user));
    }

    /** May this person send from this workspace? */
    public function enabledIn(?User $user, Workspace $workspace): bool
    {
        return $this->enabledFor($user) && $user->ownsWorkspace($workspace);
    }

    public function canWrite(User $user, Workspace $workspace): bool
    {
        return $this->enabledIn($user, $workspace) && ! $workspace->isReadonlyUser($user);
    }

    /** The PDF pipeline the mode depends on (a real renderer and the composer). */
    public function pipelineAvailable(): bool
    {
        return FormDocumentTemplate::available();
    }
}
