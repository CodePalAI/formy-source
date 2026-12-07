<?php

namespace App\Models\Mcp;

use App\Service\Mcp\Operations\EffectState;
use App\Service\Mcp\Operations\OperationFailure;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

final class McpOutboxEffect extends McpImmutableRecord
{
    protected function casts(): array
    {
        return [
            'state' => EffectState::class,
            'position' => 'integer',
            'attempts' => 'integer',
            'fence' => 'integer',
            'failure_code' => OperationFailure::class,
            'available_at' => 'immutable_datetime',
            'lease_until' => 'immutable_datetime',
            'send_started_at' => 'immutable_datetime',
            'completed_at' => 'immutable_datetime',
            'last_dispatched_at' => 'immutable_datetime',
            'payload_pruned_at' => 'immutable_datetime',
        ];
    }

    protected function immutableColumns(): array
    {
        return [
            'operation_id', 'position', 'effect_key', 'executor', 'payload_hash',
            'destination_hash', 'created_at',
        ];
    }

    public function operation(): BelongsTo
    {
        return $this->belongsTo(McpOperation::class);
    }
}
