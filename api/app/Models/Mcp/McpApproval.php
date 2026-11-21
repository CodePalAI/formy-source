<?php

namespace App\Models\Mcp;

use App\Service\Mcp\Approvals\ApprovalState;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

final class McpApproval extends McpImmutableRecord
{
    protected function casts(): array
    {
        return [
            'state' => ApprovalState::class,
            'bound_user_id' => 'integer',
            'decision_attempts' => 'integer',
            'expires_at' => 'immutable_datetime',
            'bound_at' => 'immutable_datetime',
            'decision_expires_at' => 'immutable_datetime',
            'decided_at' => 'immutable_datetime',
            'consumed_at' => 'immutable_datetime',
        ];
    }

    protected function immutableColumns(): array
    {
        return ['operation_id', 'proposal_hash', 'binding_hash', 'handoff_hash', 'expires_at', 'created_at'];
    }

    public function operation(): BelongsTo
    {
        return $this->belongsTo(McpOperation::class);
    }
}
