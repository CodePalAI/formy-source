<?php

namespace App\Models\Mcp;

use App\Service\Mcp\Operations\OperationFailure;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

final class McpOperation extends McpImmutableRecord
{
    protected function casts(): array
    {
        return [
            'user_id' => 'integer',
            'operation_version' => 'integer',
            'schema_version' => 'integer',
            'policy_version' => 'integer',
            'consent_version' => 'integer',
            'execution_authority_version' => 'integer',
            'execution_family_revision' => 'integer',
            'failure_code' => OperationFailure::class,
            'expires_at' => 'immutable_datetime',
            'retain_until' => 'immutable_datetime',
            'started_at' => 'immutable_datetime',
            'completed_at' => 'immutable_datetime',
            'cancel_requested_at' => 'immutable_datetime',
            'payload_pruned_at' => 'immutable_datetime',
            'committed_at' => 'immutable_datetime',
        ];
    }

    protected function immutableColumns(): array
    {
        return [
            'operation_type', 'operation_version', 'schema_version', 'policy_version',
            'user_id', 'principal_id', 'client_id', 'connection_id', 'consent_id', 'consent_version',
            'idempotency_scope', 'idempotency_hash', 'request_hash', 'proposal_hash',
            'binding_hash', 'authority_fingerprint', 'expires_at', 'created_at',
            'execution_authority_version', 'execution_family_revision', 'execution_targets_hash',
            'subject_operation_id',
            ...($this->subject_operation_id === null ? [] : ['retain_until']),
        ];
    }

    public function approval(): HasOne
    {
        return $this->hasOne(McpApproval::class, 'operation_id');
    }

    public function effects(): HasMany
    {
        return $this->hasMany(McpOutboxEffect::class, 'operation_id')->orderBy('position');
    }

    public function executionGrant(): HasOne
    {
        return $this->hasOne(McpExecutionGrant::class, 'operation_id');
    }
}
