<?php

namespace App\Service\AI;

use App\Models\User;
use App\Models\Workspace;
use App\Service\Enterprise\EnterpriseAiQuota;
use App\Service\Plans\PlanPolicy;

/**
 * The AI position an editor surface shows before and after spending: the
 * author's monthly allowance, or, inside a workspace covered by an enterprise
 * contract, the organisation's pooled yearly quota.
 *
 * Null when there is nothing to count down: a self-hosted install meters
 * nothing, and an unlimited self-serve tier has no figure.
 */
final class AiUsagePayload
{
    /**
     * @return array<string, mixed>|null
     */
    public static function for(User $user, ?Workspace $workspace = null): ?array
    {
        if (! pricing_enabled()) {
            return null;
        }

        $quota = app(EnterpriseAiQuota::class);
        $contract = $quota->contractFor($workspace);

        if ($contract !== null) {
            $snapshot = $quota->snapshot($contract);

            return [
                'scope' => 'contract',
                'used' => $snapshot['used'],
                'limit' => $snapshot['limit'],
                // Only a paused pool refuses requests. Under the `allow`
                // policy the count may pass the limit and AI keeps working,
                // so the client must not read zero as "blocked".
                'remaining' => $snapshot['remaining'],
                'percent' => $snapshot['percent'],
                'paused' => $snapshot['paused'],
                // Paused by Formy staff rather than by running out, which a
                // pack does not fix and the copy has to say differently.
                'paused_manually' => $snapshot['paused_manually'],
                'period_end' => $snapshot['period_end'],
                'target_plan' => null,
            ];
        }

        $limit = PlanPolicy::aiGenerationsAllowance($user);

        if ($limit === null) {
            return null;
        }

        $used = PlanPolicy::aiGenerationsUsed($user);

        return [
            'used' => $used,
            'limit' => $limit,
            'remaining' => max(0, $limit - $used),
            'target_plan' => PlanPolicy::minimumTierForLimit(
                'ai_generations_per_month',
                $limit + 1,
                PlanPolicy::tierForUser($user),
            ),
        ];
    }
}
