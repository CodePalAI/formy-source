<?php

namespace App\Models\Mcp;

use Illuminate\Database\Eloquent\Relations\BelongsTo;

final class McpExecutionGrant extends McpImmutableRecord
{
    protected function casts(): array
    {
        return [
            'authority_version' => 'integer',
            'user_id' => 'integer',
            'consent_version' => 'integer',
            'policy_version' => 'integer',
            'family_revision' => 'integer',
            'operation_version' => 'integer',
            'schema_version' => 'integer',
            'scope_ceiling' => 'array',
            'consent_expires_at' => 'immutable_datetime',
            'family_expires_at' => 'immutable_datetime',
            'family_idle_expires_at' => 'immutable_datetime',
            'expires_at' => 'immutable_datetime',
            'revoked_at' => 'immutable_datetime',
        ];
    }

    protected function immutableColumns(): array
    {
        return [
            'operation_id', 'approval_id', 'authority_version', 'user_id', 'principal_id', 'client_id',
            'connection_id', 'consent_id', 'consent_version', 'policy_version', 'family_id',
            'family_revision', 'source_token_id', 'issuer', 'resource_url', 'scope_ceiling',
            'operation_type', 'operation_version', 'schema_version', 'request_hash', 'proposal_hash',
            'binding_hash', 'authority_fingerprint', 'targets_hash', 'consent_expires_at',
            'family_expires_at', 'family_idle_expires_at', 'expires_at', 'created_at',
        ];
    }

    public function operation(): BelongsTo
    {
        return $this->belongsTo(McpOperation::class);
    }
}
