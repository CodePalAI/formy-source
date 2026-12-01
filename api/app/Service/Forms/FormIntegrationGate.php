<?php

namespace App\Service\Forms;

use App\Exceptions\PlanLimitException;
use App\Models\Forms\Form;
use App\Service\Enterprise\EnterpriseContracts;
use App\Service\Morning\MorningAvailability;
use App\Service\Plans\PlanPolicy;
use App\Service\Zapier\ZapierAvailability;

/**
 * Server-authoritative check that a workspace may wire up a given integration.
 *
 * Extracted so it can run *before* field validation. Otherwise a workspace
 * without the entitlement gets a list of validation errors describing the
 * shape of an integration it cannot use at all — which is both a worse
 * message and a needless disclosure of the configuration schema.
 */
class FormIntegrationGate
{
    public static function assert(Form $form, string $integrationId): void
    {
        abort_if(
            $integrationId === 'sms' && app(EnterpriseContracts::class)->excludesChannel($form->workspace, 'sms'),
            403,
            trans('sms.validation.contract_excluded'),
        );

        // A rollout or account feature flag must never turn Free into a paid
        // SMS plan. Quota and recipient permission remain separate checks.
        if ($integrationId === 'sms'
            && ! PlanPolicy::tierAtLeast(PlanPolicy::tierForWorkspace($form->workspace), PlanPolicy::TIER_LITE)) {
            throw new PlanLimitException(
                limitCode: 'phone_delivery',
                feature: 'phone_delivery',
                targetPlan: PlanPolicy::TIER_LITE,
                context: ['integration_id' => $integrationId],
            );
        }

        if ($integrationId === MorningAvailability::INTEGRATION_ID) {
            // Morning needs the deployment/allowlist gate too, because the
            // plan feature reads true on every install where pricing is off.
            MorningAvailability::assertAvailable($form->workspace);

            return;
        }

        if ($integrationId === ZapierAvailability::INTEGRATION_ID) {
            // While Zapier is open only to the pilot list, the registry keeps
            // its entry for the whole install, so this is what stops another
            // workspace wiring one up through the API.
            ZapierAvailability::assertAvailable($form->workspace);
        }

        PlanPolicy::assertCanUseIntegration($form->workspace, $integrationId);
    }
}
