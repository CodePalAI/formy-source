<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;

/**
 * Copies a form's integrations onto its duplicate, one policy per integration.
 *
 * `Form::duplicate()` is `$form->replicate()`, which copies columns and no
 * relations, so a duplicated form used to arrive with none of its
 * integrations and no indication that anything was left behind. Restoring
 * them wholesale is not the fix either: an integration row is not always
 * self-contained configuration. Some rows are a *handle* on something that
 * lives outside this database, and copying the handle points two forms at one
 * external object.
 *
 * So each registry entry declares how it duplicates, and anything the
 * registry does not vouch for is left behind rather than guessed at:
 *
 * - `copy` (the default) — the row is self-contained configuration the user
 *   authored: an address, a webhook URL, a message template. Duplicating the
 *   form is a request to duplicate that too.
 * - `inactive` — the configuration is worth keeping but going live is a
 *   decision that must be re-made against the new form. The copy is created
 *   switched off; both the generic runner and Morning's dedicated runner gate
 *   on `status`, so an inactive row cannot fire.
 * - `skip` — the row cannot be meaningfully copied at all.
 *
 * @see \App\Http\Controllers\Forms\FormController::duplicate()
 */
class FormIntegrationDuplicator
{
    public const POLICY_COPY = 'copy';
    public const POLICY_INACTIVE = 'inactive';
    public const POLICY_SKIP = 'skip';

    private const POLICIES = [
        self::POLICY_COPY,
        self::POLICY_INACTIVE,
        self::POLICY_SKIP,
    ];

    /**
     * @return array{copied: list<string>, deactivated: list<string>, skipped: list<string>}
     */
    public function duplicate(Form $source, Form $copy): array
    {
        $outcome = ['copied' => [], 'deactivated' => [], 'skipped' => []];

        // lazyById() rather than get(): a form's integration count is
        // unbounded, and this runs inside the duplicate transaction.
        // Soft-deleted rows are excluded by the relation, which is what we
        // want — a removed integration must not come back through a copy.
        $source->integrations()->lazyById()->each(
            function (FormIntegration $integration) use ($copy, &$outcome): void {
                $driveLinkedSheets = $integration->integration_id === 'google_sheets'
                    && \App\Service\Integrations\Sheets\SheetsAttachmentLinks::usesDrive($integration->data);
                $policy = $driveLinkedSheets ? self::POLICY_INACTIVE : $this->policyFor($integration->integration_id);

                if ($policy === self::POLICY_SKIP) {
                    $outcome['skipped'][] = $integration->integration_id;

                    return;
                }

                $deactivate = $policy === self::POLICY_INACTIVE
                    && $integration->status === FormIntegration::STATUS_ACTIVE;

                $copy->integrations()->create([
                    'integration_id' => $driveLinkedSheets
                        ? \App\Service\Integrations\Sheets\SheetsProtocol::INTEGRATION_ID : $integration->integration_id,
                    'status' => $policy === self::POLICY_INACTIVE
                        ? FormIntegration::STATUS_INACTIVE
                        : $integration->status,
                    'logic' => $integration->logic,
                    // Field references inside `data` (mention tags, logic
                    // conditions, column mappings) address form properties by
                    // id, and replicate() carries `properties` over verbatim,
                    // so those ids still resolve against the copy.
                    'data' => $driveLinkedSheets
                        ? app(\App\Service\Integrations\Sheets\SheetsAttachmentLinks::class)->copyData($integration)
                        : ($integration->integration_id === 'sms'
                            ? \Illuminate\Support\Arr::except((array) $integration->data, ['permission', 'fixed_consent_confirmed'])
                            : $integration->data),
                    // An unconfigured Sheets copy chooses its own account.
                    'oauth_id' => $driveLinkedSheets ? null : $integration->oauth_id,
                ]);

                $outcome[$deactivate ? 'deactivated' : 'copied'][] = $integration->integration_id;
            }
        );

        return $outcome;
    }

    /**
     * Resolve the duplication policy for an integration id, failing closed.
     *
     * An id with no registry entry is skipped rather than copied. That is not
     * a theoretical case: `FormIntegration::getAllIntegrations()` drops any
     * entry whose `deployment_flag` is off, so on an install where the Morning
     * kill switch is off its rows resolve to nothing here. Copying a row the
     * registry refuses to describe would recreate, on a second form, state
     * this install has deliberately disowned.
     */
    private function policyFor(string $integrationId): string
    {
        $integration = FormIntegration::getIntegration($integrationId);

        if ($integration === null) {
            return self::POLICY_SKIP;
        }

        $policy = $integration['duplication'] ?? self::POLICY_COPY;

        return in_array($policy, self::POLICIES, true) ? $policy : self::POLICY_SKIP;
    }
}
