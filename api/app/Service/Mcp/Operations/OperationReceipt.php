<?php

namespace App\Service\Mcp\Operations;

use App\Models\Mcp\McpOperation;
use App\Models\Mcp\McpOutboxEffect;
use stdClass;

final class OperationReceipt
{
    public static function from(McpOperation $operation): stdClass
    {
        $effects = $operation->effects()->get(['position', 'state', 'failure_code']);
        $count = fn (EffectState $state): int => $effects->where('state', $state)->count();

        return (object) [
            'operation_id' => $operation->id,
            'operation_type' => $operation->operation_type,
            'operation_version' => $operation->operation_version,
            'state' => $operation->state,
            'total' => $effects->count(),
            'completed' => $count(EffectState::Succeeded) + $count(EffectState::Delivered),
            'failed' => $count(EffectState::Failed),
            'accepted' => $count(EffectState::Accepted),
            'uncertain' => $count(EffectState::Uncertain),
            'cancel_requested' => $operation->cancel_requested_at !== null,
            'artifact_ids' => [],
            'outcomes' => $effects->take(100)->map(fn (McpOutboxEffect $effect): stdClass => (object) [
                'item_id' => $effect->position,
                'state' => $effect->state->receiptState(),
                'code' => match ($effect->state) {
                    EffectState::Uncertain => 'unknown_effect',
                    EffectState::Cancelled => match ($effect->failure_code) {
                        OperationFailure::Revoked => 'revoked',
                        OperationFailure::Expired => 'expired',
                        default => 'cancelled',
                    },
                    EffectState::Failed => match ($effect->failure_code) {
                        OperationFailure::NotConfigured => 'not_configured',
                        OperationFailure::Forbidden => 'not_authorized',
                        OperationFailure::StaleProposal => 'conflict',
                        OperationFailure::LimitExceeded => 'limit_exceeded',
                        default => 'provider_failure',
                    },
                    default => null,
                },
            ])->values()->all(),
            'outcomes_truncated' => $effects->count() > 100,
        ];
    }
}
